/**
 * JR 路線図 (JR Railway Map)
 * 全国路線図ビューア - 関東エリア & 全国新幹線
 */

(function () {
  'use strict';

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // 非ボタン要素へキーボード操作 (Enter / Space) と button ロールを付与する共通ヘルパー
  function makeKeyboardActivatable(el, onActivate) {
    if (!el || typeof onActivate !== 'function') return;
    if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
    el.addEventListener('click', (e) => {
      onActivate(e);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onActivate(e);
      }
    });
  }

  // モーダル用の軽量フォーカストラップ & 閉鎖時フォーカス復帰
  const MODAL_FOCUS_STATE = (typeof WeakMap !== 'undefined') ? new WeakMap() : null;

  function getFocusableElements(container) {
    if (!container) return [];
    const selectors = [
      'button:not([disabled])',
      'a[href]',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])'
    ].join(',');
    return Array.from(container.querySelectorAll(selectors)).filter(el => {
      if (el.offsetParent === null) return false;
      const st = window.getComputedStyle ? window.getComputedStyle(el) : null;
      return !st || (st.visibility !== 'hidden' && st.display !== 'none');
    });
  }

  function activateModalFocus(modalEl, initialFocusEl) {
    if (!modalEl) return;
    if (MODAL_FOCUS_STATE && MODAL_FOCUS_STATE.has(modalEl)) {
      const prev = MODAL_FOCUS_STATE.get(modalEl);
      if (prev && prev.trapHandler) modalEl.removeEventListener('keydown', prev.trapHandler);
    }
    const prevFocus = (document.activeElement && typeof document.activeElement.focus === 'function')
      ? document.activeElement
      : null;
    const trapHandler = (e) => {
      if (e.key !== 'Tab') return;
      const focusables = getFocusableElements(modalEl);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    modalEl.addEventListener('keydown', trapHandler);
    if (MODAL_FOCUS_STATE) MODAL_FOCUS_STATE.set(modalEl, { prevFocus, trapHandler });
    setTimeout(() => {
      if (initialFocusEl && typeof initialFocusEl.focus === 'function') {
        initialFocusEl.focus();
        if (typeof initialFocusEl.select === 'function') initialFocusEl.select();
      } else {
        const focusables = getFocusableElements(modalEl);
        if (focusables.length > 0) focusables[0].focus();
      }
    }, 10);
  }

  function deactivateModalFocus(modalEl) {
    if (!modalEl || !MODAL_FOCUS_STATE) return;
    const state = MODAL_FOCUS_STATE.get(modalEl);
    if (!state) return;
    if (state.trapHandler) modalEl.removeEventListener('keydown', state.trapHandler);
    MODAL_FOCUS_STATE.delete(modalEl);
    if (state.prevFocus && document.contains(state.prevFocus) && typeof state.prevFocus.focus === 'function') {
      try { state.prevFocus.focus(); } catch (e) {}
    }
  }

  // --- 定数 & 状態管理 ---
  const STATIONS = (typeof window !== 'undefined' && window.JR_STATIONS) ? window.JR_STATIONS : ((typeof require !== 'undefined') ? (require('./data/build-data.js').JR_STATIONS || {}) : {});
  const LINES = (typeof window !== 'undefined' && window.JR_LINES) ? window.JR_LINES : ((typeof require !== 'undefined') ? (require('./data/build-data.js').JR_LINES || []) : []);
  const CATEGORIES = (typeof window !== 'undefined' && window.JR_CATEGORIES) ? window.JR_CATEGORIES : [];
  const TOPO = (typeof window !== 'undefined' && window.JR_TOPO) ? window.JR_TOPO : null;

  const STATE = {
    currentCategory: 'all',
    selectedLineId: null,
    selectedStationId: null,
    currentPreset: 'kanto',
    placedStationBoxes: [],
    showSuburbanLayer: false,
    showCityZonesLayer: false,
    showShinkansen: true
  };

  // プリセット座標 (MapLibre GL JS: [lng, lat])
  const PRESETS = {
    kanto: { center: [139.7671, 35.6812], zoom: 8.2 },
    kansai: { center: [135.5023, 34.6937], zoom: 8.2 },
    tokai: { center: [136.8815, 35.1709], zoom: 8.2 },
    hokkaido: { center: [141.3508, 43.0687], zoom: 7.2 },
    tohoku: { center: [140.8694, 38.2682], zoom: 6.5 },
    chugoku: { center: [133.0, 34.5], zoom: 7.2 },
    shikoku: { center: [133.5, 33.8], zoom: 7.2 },
    kyushu: { center: [130.8, 33.0], zoom: 7.2 },
    japan: { center: [138.2529, 36.2048], zoom: 5.5 }
  };

  // --- 駅名ラベルの階層定義 (重なり防止システム) ---
  // Tier 1: ズームアウト(ズーム6〜11)でも重ならない全国広域・代表メガハブ駅
  const TIER1_MEGA_HUBS = new Set([
    'tokyo', 'shinjuku', 'yokohama', 'omiya', 'chiba', 'takasaki', 'utsunomiya', 'mito', 'odawara',
    'nagoya', 'shin-osaka', 'sendai', 'niigata', 'kanazawa', 'morioka', 'shin-aomori', 'aomori', 'akita',
    'yamagata', 'fukushima', 'koriyama', 'nagano', 'shin-hakodate-hokuto', 'sapporo', 'hakata', 'hiroshima', 'okayama',
    'kumamoto', 'kagoshima-chuo', 'nagasaki', 'toyama', 'fukui', 'tsuruga'
  ]);

  const TIER1_STATION_NAMES = new Set([
    '札幌', '旭川', '函館', '新函館北斗',
    '青森', '新青森', '八戸', '盛岡', '秋田', '山形', '仙台', '福島', '郡山',
    '新潟', '長野', '富山', '金沢', '福井', '敦賀',
    '東京', '品川', '上野', '新宿', '渋谷', '池袋', '横浜', '大宮', '千葉', '高崎', '宇都宮', '水戸',
    '静岡', '浜松', '名古屋', '豊橋', '岐阜', '米原',
    '京都', '大阪', '新大阪', '天王寺', '三ノ宮', '神戸', '姫路', '奈良', '和歌山',
    '岡山', '広島', '鳥取', '松江', '新山口', '下関',
    '高松', '徳島', '松山', '高知',
    '小倉', '博多', '佐賀', '長崎', '熊本', '大分', '宮崎', '鹿児島中央'
  ]);

  // Tier 2: ズーム12以上で表示する大都市圏主要ターミナル・地域拠点駅
  const TIER2_MAJOR_HUBS = new Set([
    'shibuya', 'ikebukuro', 'ueno', 'shinagawa', 'tachikawa', 'hachioji', 'kawasaki',
    'ofuna', 'funabashi', 'kashiwa', 'oyama', 'kumagaya', 'kisarazu', 'atami', 'otsuki', 'shizuoka', 'kyoto',
    'matsumoto', 'nagaoka', 'hachinohe', 'ichinoseki', 'hirosaki', 'aizu-wakamatsu', 'iwaki', 'yonezawa', 'shinjo', 'kitakami', 'kofu',
    'shin-kobe', 'himeji', 'shin-yamaguchi', 'kokura', 'shin-tosu', 'takeo-onsen', 'shin-takaoka', 'kurobe-unazukionsen', 'kaga-onsen', 'komatsu', 'itoigawa', 'st-afiv4v'
  ]);

  const TIER2_STATION_NAMES = new Set([
    '帯広', '釧路', '北見', '網走', '稚内', '室蘭', '苫小牧', '新千歳空港', '小樽', '岩見沢', '滝川',
    '弘前', '一ノ関', '北上', '酒田', '鶴岡', '米沢', '新庄', 'いわき', '会津若松',
    '長岡', '柏崎', '直江津', '糸魚川', '上越妙高', '松本', '上田', '軽井沢', '佐久平', '高岡', '新高岡', '小松', '加賀温泉', '越前たけふ', '芦原温泉',
    '立川', '八王子', '川崎', '大船', '藤沢', '小田原', '船橋', '柏', '木更津', '小山', '熊谷', '大月', '熱海', '甲府',
    '沼津', '富士', '掛川', '三島', '多治見', '中津川', '高山', '松阪', '津', '伊勢市', '四日市',
    '草津', '山科', '鶴橋', '京橋', '弁天町', '新今宮', '西九条', '福知山', '舞鶴', '近江今津', '尼崎', '西宮', '明石', '相生',
    '倉敷', '津山', '新見', '尾道', '福山', '三原', '呉', '岩国', '徳山', '防府', '宇部', '出雲市', '益田',
    '坂出', '丸亀', '多度津', '今治', '宇和島', '鳴門', '阿南', '窪川',
    '門司港', '折尾', '黒崎', '鳥栖', '新鳥栖', '武雄温泉', '嬉野温泉', '諫早', '新大村', '八代', '川内', '延岡', '指宿', '隼人', '吉松'
  ]);

  // Tier 3: ズーム14以上で表示する主要乗換駅・拠点駅
  const TIER3_LOCAL_HUBS = new Set([
    'akabane', 'musashi-kosugi', 'kinshicho', 'nakano', 'machida', 'shin-yokohama',
    'fujisawa', 'tsudanuma', 'kaihimmakuhari', 'toride', 'komagawa', 'kawagoe', 'haijima', 'ebina',
    'hashimoto', 'chigasaki', 'hiratsuka', 'shin-kiba', 'maihama', 'shin-matsudo', 'musashi-urawa',
    'minami-urawa', 'kokubunji', 'ogikubo', 'mitaka', 'shimbashi', 'hamamatsucho', 'akihabara', 'kanda',
    'sakata', 'tsuruoka', 'ishinomaki', 'kesennuma', 'kamaishi', 'miyako', 'odate', 'noshiro',
    'sakudaira', 'karuizawa', 'ueda', 'minakami', 'echigo-yuzawa', 'shibukawa', 'kashimajingu', 'hitachi-daigo',
    'annaka', 'yokokawa', 'naoetsu', 'kashiwazaki', 'niitsu', 'shibata', 'echizen-takefu', 'awara-onsen', 'ureshino-onsen', 'shin-omura', 'isahaya'
  ]);

  function isMajorStation(stOrId) {
    if (!stOrId) return false;
    const id = typeof stOrId === 'string' ? stOrId : stOrId.id;
    const st = typeof stOrId === 'string' ? STATIONS[stOrId] : stOrId;
    const name = st ? st.name : '';
    return TIER1_MEGA_HUBS.has(id) ||
           TIER1_STATION_NAMES.has(name) ||
           TIER2_MAJOR_HUBS.has(id) ||
           TIER2_STATION_NAMES.has(name);
  }

  // --- MapLibre GL JS 地図 & 状態管理 ---
  let map = null;
  const lineCoordinatesMap = new Map(); // lineId -> [[lng, lat], ...]
  const linePolylines = new Map(); // 互換性用
  const stationMarkers = new Map(); // 互換性用
  let hoverPopup = null;
  let cachedSuburbanGeoJSON = null;
  let cachedCityZonesGeoJSON = null;

  // =======================================================
  // 1. 初期化
  // =======================================================
  function init() {
    if (typeof maplibregl === 'undefined') {
      console.error('MapLibre GL JS library is not loaded.');
      const appEl = document.getElementById('app');
      if (appEl) {
        const errorDiv = document.createElement('div');
        errorDiv.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#1e293b;color:#fff;padding:24px;border-radius:12px;text-align:center;max-width:320px;box-shadow:0 8px 30px rgba(0,0,0,0.5);z-index:99999;';
        errorDiv.innerHTML = '<h3 style="margin-bottom:8px;font-size:16px;">地図ライブラリ読込中</h3><p style="font-size:13px;color:#94a3b8;margin-bottom:12px;">インターネット接続をご確認の上、ページを再読込してください。</p><button type="button" onclick="location.reload()" style="background:#0078d7;color:#fff;border:none;padding:6px 16px;border-radius:6px;cursor:pointer;font-weight:700;">再読込</button>';
        appEl.appendChild(errorDiv);
      }
      return;
    }

    prepareStationSearchIndex();
    normalizeStationPrefectures();
    initDuplicateStations();
    precomputeStationScores();
    initMap();
    buildAdjacentStationsIndex();
    setupEventHandlers();
    initRouteEngineUI();
    initReachabilityUI();
  }

  const NORMALIZED_STATION_NAME_SET = new Set();

  function normalizeStationText(str) {
    if (!str) return '';
    return String(str)
      .trim()
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60))
      .replace(/[ヶゖ]/g, 'け')
      .replace(/\s+/g, ' ');
  }

  function normalizeStationSearchQuery(query) {
    const raw = normalizeStationText(query);
    if (!raw) return { nameQuery: '', prefFilter: null };

    let namePart = raw;
    let prefFilter = null;
    const parenM = raw.match(/^(.+?)\((.*?)\)?$/);
    if (parenM) {
      namePart = parenM[1].trim();
      prefFilter = parenM[2].trim().replace(/[都府県]$/, '');
    }

    if (namePart.length > 1 && namePart.endsWith('駅') && !NORMALIZED_STATION_NAME_SET.has(namePart)) {
      namePart = namePart.slice(0, -1).trim();
    }

    return { nameQuery: namePart, prefFilter };
  }

  function findUniqueExactStationMatch(query) {
    const { nameQuery, prefFilter } = normalizeStationSearchQuery(query);
    if (!nameQuery) return null;
    const matches = [];
    for (const id in STATIONS) {
      const st = STATIONS[id];
      const stNameNorm = st._nameNorm || normalizeStationText(st.name);
      if (stNameNorm === nameQuery) {
        if (prefFilter) {
          const stPrefAbbr = normalizeStationText(getPrefAbbr(st.pref));
          const stPrefFull = normalizeStationText(st.pref);
          if (
            stPrefAbbr === prefFilter ||
            stPrefFull === prefFilter ||
            stPrefAbbr.includes(prefFilter) ||
            prefFilter.includes(stPrefAbbr)
          ) {
            matches.push(st);
          }
        } else {
          matches.push(st);
        }
      }
    }
    return matches.length === 1 ? matches[0] : null;
  }

  // 検索用インデックスの事前構築 (検索時の文字列生成オーバーヘッドを完全排除)
  function prepareStationSearchIndex() {
    NORMALIZED_STATION_NAME_SET.clear();
    for (const id in STATIONS) {
      const st = STATIONS[id];
      st._nameLower = (st.name || '').toLowerCase();
      st._kanaLower = (st.kana || '').toLowerCase();
      st._enLower = (getStationEnName(st) || '').toLowerCase();
      st._nameNorm = normalizeStationText(st.name);
      st._kanaNorm = normalizeStationText(st.kana || '');
      st._enNorm = normalizeStationText(getStationEnName(st) || '');
      if (st._nameNorm) NORMALIZED_STATION_NAME_SET.add(st._nameNorm);
    }
  }

  // =======================================================
  // 同名駅の自動検出・UI表記（都道府県併記）・マルス表記マスタ
  // =======================================================
  const DUPLICATE_STATION_NAMES = new Set();
  const DUPLICATE_STATION_IDS = new Map(); // id -> { name, pref, prefAbbr, uiName, marsName }

  function getPrefAbbr(pref) {
    if (!pref) return '';
    if (pref === '北海道') return '北海道';
    return pref.replace(/[都府県]$/, '');
  }

  function initDuplicateStations() {
    if (!STATIONS) return;
    const nameMap = {};
    for (const id in STATIONS) {
      const st = STATIONS[id];
      if (!nameMap[st.name]) nameMap[st.name] = [];
      nameMap[st.name].push({ id, ...st });
    }
    const marsMap = (window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.MARS_DUPLICATE_STATION_MAP) || {};

    for (const name in nameMap) {
      const list = nameMap[name];
      if (list.length > 1) {
        DUPLICATE_STATION_NAMES.add(name);
        for (const st of list) {
          const prefAbbr = getPrefAbbr(st.pref);
          const uiName = `${st.name}（${prefAbbr}）`;
          const marsName = marsMap[st.id] || st.name;
          const info = {
            id: st.id,
            name: st.name,
            pref: st.pref,
            prefAbbr,
            uiName,
            marsName
          };
          DUPLICATE_STATION_IDS.set(st.id, info);
          if (STATIONS[st.id]) {
            STATIONS[st.id]._uiName = uiName;
            STATIONS[st.id]._marsName = marsName;
            STATIONS[st.id]._isDuplicate = true;
          }
        }
      }
    }
  }

  function getStationUiName(stOrId) {
    if (!stOrId) return '';
    const id = typeof stOrId === 'string' ? stOrId : stOrId.id;
    if (DUPLICATE_STATION_IDS.has(id)) {
      return DUPLICATE_STATION_IDS.get(id).uiName;
    }
    const st = STATIONS[id] || (typeof stOrId === 'object' ? stOrId : null);
    if (!st) return typeof stOrId === 'string' ? stOrId : '';
    if (DUPLICATE_STATION_NAMES.has(st.name)) {
      const prefAbbr = getPrefAbbr(st.pref);
      return `${st.name}（${prefAbbr}）`;
    }
    return st.name;
  }

  function getStationMarsName(stOrId) {
    if (!stOrId) return '';
    const id = typeof stOrId === 'string' ? stOrId : stOrId.id;
    if (DUPLICATE_STATION_IDS.has(id)) {
      return DUPLICATE_STATION_IDS.get(id).marsName;
    }
    const marsMap = (window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.MARS_DUPLICATE_STATION_MAP) || {};
    if (marsMap[id]) return marsMap[id];
    const dispMap = (window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.MARS_STATION_DISPLAY_MAP) || {};
    if (dispMap[id]) return dispMap[id];
    const st = STATIONS[id] || (typeof stOrId === 'object' ? stOrId : null);
    const rawName = st ? st.name : (typeof stOrId === 'string' ? stOrId : '');
    if (rawName === '新函館北斗') return '新函館';
    return rawName;
  }

  function getStationHistoryName(stOrId) {
    if (!stOrId) return '';
    const id = typeof stOrId === 'string' ? stOrId : stOrId.id;
    if (DUPLICATE_STATION_IDS.has(id)) {
      return DUPLICATE_STATION_IDS.get(id).marsName;
    }
    const marsMap = (window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.MARS_DUPLICATE_STATION_MAP) || {};
    if (marsMap[id]) return marsMap[id];
    const st = STATIONS[id] || (typeof stOrId === 'object' ? stOrId : null);
    return st ? st.name : (typeof stOrId === 'string' ? stOrId : '');
  }

  // =======================================================
  // 駅名入力欄ゴーストサフィックス・共通ヘルパー関数
  // =======================================================
  function attachStationGhostOverlay(inputEl) {
    if (!inputEl) return null;
    if (inputEl._ghostOverlay) return inputEl._ghostOverlay;

    const overlay = document.createElement('div');
    overlay.className = 'station-input-ghost-overlay';
    overlay.setAttribute('aria-hidden', 'true');

    const mirror = document.createElement('span');
    mirror.className = 'ghost-mirror';

    const pref = document.createElement('span');
    pref.className = 'ghost-pref';

    overlay.appendChild(mirror);
    overlay.appendChild(pref);

    // input要素の直後に挿入 (親ラッパー内に配置)
    if (inputEl.parentNode) {
      inputEl.parentNode.insertBefore(overlay, inputEl.nextSibling);
    }

    inputEl._ghostOverlay = overlay;
    inputEl._ghostMirror = mirror;
    inputEl._ghostPref = pref;

    attachAutoSelectOnFocus(inputEl);

    // スクロール同期
    inputEl.addEventListener('scroll', () => {
      overlay.scrollLeft = inputEl.scrollLeft;
    });

    // 文字編集時（1文字でも書き換えたら即座に data-id とゴースト表示をクリア）
    inputEl.addEventListener('input', () => {
      inputEl.removeAttribute('data-id');
      mirror.textContent = '';
      pref.textContent = '';
    });

    // フォーカス状態の同期
    inputEl.addEventListener('focus', () => {
      overlay.classList.add('is-focused');
    });
    inputEl.addEventListener('blur', () => {
      overlay.classList.remove('is-focused');
    });

    return overlay;
  }

  function setStationInputValue(inputEl, st) {
    if (!inputEl) return;
    if (DUPLICATE_STATION_IDS.size === 0 && typeof initDuplicateStations === 'function') {
      initDuplicateStations();
    }
    if (!inputEl._ghostOverlay) {
      attachStationGhostOverlay(inputEl);
    }
    const resolvedSt = typeof st === 'string' ? STATIONS[st] : st;
    if (!resolvedSt) {
      clearStationInputValue(inputEl);
      return;
    }

    inputEl.value = resolvedSt.name;
    inputEl.setAttribute('data-id', resolvedSt.id);

    const isDuplicate = DUPLICATE_STATION_IDS.has(resolvedSt.id) || DUPLICATE_STATION_NAMES.has(resolvedSt.name);
    if (isDuplicate) {
      const prefAbbr = getPrefAbbr(resolvedSt.pref);
      if (inputEl._ghostMirror) inputEl._ghostMirror.textContent = resolvedSt.name;
      if (inputEl._ghostPref) inputEl._ghostPref.textContent = `（${prefAbbr}）`;
    } else {
      if (inputEl._ghostMirror) inputEl._ghostMirror.textContent = '';
      if (inputEl._ghostPref) inputEl._ghostPref.textContent = '';
    }

    if (inputEl._ghostOverlay) {
      inputEl._ghostOverlay.scrollLeft = inputEl.scrollLeft;
    }
    syncInputClearButton(inputEl);
  }

  function clearStationInputValue(inputEl) {
    if (!inputEl) return;
    if (!inputEl._ghostOverlay) {
      attachStationGhostOverlay(inputEl);
    }
    inputEl.value = '';
    inputEl.removeAttribute('data-id');
    if (inputEl._ghostMirror) inputEl._ghostMirror.textContent = '';
    if (inputEl._ghostPref) inputEl._ghostPref.textContent = '';
    if (inputEl._ghostOverlay) {
      inputEl._ghostOverlay.scrollLeft = 0;
    }
    syncInputClearButton(inputEl);
  }

  function swapStationInputs(inputA, inputB) {
    if (!inputA || !inputB) return;
    if (!inputA._ghostOverlay) attachStationGhostOverlay(inputA);
    if (!inputB._ghostOverlay) attachStationGhostOverlay(inputB);

    const valA = inputA.value;
    const idA = inputA.getAttribute('data-id');
    const mirrorA = inputA._ghostMirror ? inputA._ghostMirror.textContent : '';
    const prefA = inputA._ghostPref ? inputA._ghostPref.textContent : '';

    const valB = inputB.value;
    const idB = inputB.getAttribute('data-id');
    const mirrorB = inputB._ghostMirror ? inputB._ghostMirror.textContent : '';
    const prefB = inputB._ghostPref ? inputB._ghostPref.textContent : '';

    inputA.value = valB;
    if (idB) inputA.setAttribute('data-id', idB);
    else inputA.removeAttribute('data-id');
    if (inputA._ghostMirror) inputA._ghostMirror.textContent = mirrorB;
    if (inputA._ghostPref) inputA._ghostPref.textContent = prefB;

    inputB.value = valA;
    if (idA) inputB.setAttribute('data-id', idA);
    else inputB.removeAttribute('data-id');
    if (inputB._ghostMirror) inputB._ghostMirror.textContent = mirrorA;
    if (inputB._ghostPref) inputB._ghostPref.textContent = prefA;

    if (inputA._ghostOverlay) inputA._ghostOverlay.scrollLeft = inputA.scrollLeft;
    if (inputB._ghostOverlay) inputB._ghostOverlay.scrollLeft = inputB.scrollLeft;

    syncInputClearButton(inputA);
    syncInputClearButton(inputB);
  }

  function attachAutoSelectOnFocus(inputEl) {
    if (!inputEl || inputEl._autoSelectAttached) return;
    inputEl._autoSelectAttached = true;
    let wasFocusedOnMouseDown = false;
    let suppressNextMouseUp = false;

    inputEl.addEventListener('mousedown', () => {
      wasFocusedOnMouseDown = (document.activeElement === inputEl);
      if (wasFocusedOnMouseDown) {
        suppressNextMouseUp = false;
      }
    });

    inputEl.addEventListener('focus', () => {
      if (inputEl.value && inputEl.value.length > 0) {
        suppressNextMouseUp = !wasFocusedOnMouseDown;
        try {
          inputEl.select();
        } catch (err) {}
      } else {
        suppressNextMouseUp = false;
      }
      wasFocusedOnMouseDown = false;
    });

    inputEl.addEventListener('mouseup', (e) => {
      if (!suppressNextMouseUp) return;
      suppressNextMouseUp = false;
      if (inputEl.value && inputEl.selectionStart === 0 && inputEl.selectionEnd === inputEl.value.length) {
        e.preventDefault();
      }
    });

    inputEl.addEventListener('blur', () => {
      suppressNextMouseUp = false;
      wasFocusedOnMouseDown = false;
    });
  }

  // 入力欄内の消去ボタン（✕）の表示/非表示同期
  function syncInputClearButton(inputEl) {
    if (!inputEl) return;
    const clearBtn = inputEl.parentElement ? inputEl.parentElement.querySelector('.btn-input-clear') : null;
    if (clearBtn) {
      const hasContent = !!(inputEl.value.trim() || inputEl.getAttribute('data-id'));
      clearBtn.style.display = hasContent ? 'inline-flex' : 'none';
    }
  }

  function syncAllInputClearButtons() {
    document.querySelectorAll('.route-station-input').forEach(syncInputClearButton);
  }

  // 表示中の全駅行（発駅、経由駅、着駅）を順序通りに取得
  function getVisibleStationRows() {
    const deptRow = document.querySelector('.route-input-row.dept-row');
    const viaContainer = document.getElementById('route-via-container');
    const viaRows = viaContainer ? Array.from(viaContainer.querySelectorAll('.route-input-row.via-row')) : [];
    const destRow = document.querySelector('.route-input-row.dest-row');
    const rows = [];
    if (deptRow) rows.push(deptRow);
    viaRows.forEach(r => rows.push(r));
    if (destRow && destRow.style.display !== 'none') rows.push(destRow);
    return rows;
  }

  function getRowStationData(row) {
    if (!row) return { st: null, val: '', id: '' };
    const input = row.querySelector('.route-station-input');
    if (!input) return { st: null, val: '', id: '' };
    const id = input.getAttribute('data-id');
    const st = (id && typeof STATIONS !== 'undefined' && STATIONS[id]) ? STATIONS[id] : null;
    return { st: st, val: input.value || '', id: id || '' };
  }

  function setRowStationData(row, data) {
    if (!row) return;
    const input = row.querySelector('.route-station-input');
    if (!input) return;
    if (data.st) {
      setStationInputValue(input, data.st);
    } else if (data.id && typeof STATIONS !== 'undefined' && STATIONS[data.id]) {
      setStationInputValue(input, STATIONS[data.id]);
    } else if (data.val) {
      input.value = data.val;
      input.removeAttribute('data-id');
      input.classList.remove('is-filled');
      if (input._ghostMirror) input._ghostMirror.textContent = '';
      if (input._ghostPref) input._ghostPref.textContent = '';
    } else {
      clearStationInputValue(input);
    }
    syncInputClearButton(input);
  }

  function swapRowData(r1, r2) {
    if (!r1 || !r2) return;
    const d1 = getRowStationData(r1);
    const d2 = getRowStationData(r2);
    setRowStationData(r1, d2);
    setRowStationData(r2, d1);
    updateViaStationNumbers();
    syncAllInputClearButtons();
    updateShinkansenCandidateChips();
    markInputChanged();
  }

  let draggedStationRow = null;

  function setupStationRowDragAndDrop(row) {
    if (!row || row._dragDropBound) return;
    row._dragDropBound = true;

    const handle = row.querySelector('.route-drag-handle');
    if (handle) {
      handle.draggable = true;
      handle.addEventListener('dragstart', (e) => {
        draggedStationRow = row;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', row.id || row.className);
        setTimeout(() => {
          row.classList.add('is-dragging');
        }, 0);
      });

      handle.addEventListener('dragend', () => {
        row.classList.remove('is-dragging');
        document.querySelectorAll('.route-input-row').forEach(r => {
          r.classList.remove('drag-over-above', 'drag-over-below', 'is-dragging');
        });
        draggedStationRow = null;
      });
    }

    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (!draggedStationRow || draggedStationRow === row) return;

      const rect = row.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (e.clientY < midY) {
        row.classList.add('drag-over-above');
        row.classList.remove('drag-over-below');
      } else {
        row.classList.add('drag-over-below');
        row.classList.remove('drag-over-above');
      }
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('drag-over-above', 'drag-over-below');
    });

    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('drag-over-above', 'drag-over-below');
      if (!draggedStationRow || draggedStationRow === row) return;

      const rows = getVisibleStationRows();
      const fromIdx = rows.indexOf(draggedStationRow);
      const toIdx = rows.indexOf(row);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

      const rect = row.getBoundingClientRect();
      const isAbove = (e.clientY < rect.top + rect.height / 2);

      const dataList = rows.map(getRowStationData);
      const movedItem = dataList.splice(fromIdx, 1)[0];

      let targetIdx = toIdx;
      if (fromIdx < toIdx) {
        targetIdx = isAbove ? toIdx - 1 : toIdx;
      } else {
        targetIdx = isAbove ? toIdx : toIdx + 1;
      }
      if (targetIdx < 0) targetIdx = 0;
      if (targetIdx > dataList.length) targetIdx = dataList.length;

      dataList.splice(targetIdx, 0, movedItem);

      rows.forEach((r, idx) => {
        setRowStationData(r, dataList[idx]);
      });

      updateViaStationNumbers();
      syncAllInputClearButtons();
      updateShinkansenCandidateChips();
      markInputChanged();
    });

    // キーボード操作: Alt+ArrowUp / Alt+ArrowDown
    const input = row.querySelector('.route-station-input');
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          const rows = getVisibleStationRows();
          const curIdx = rows.indexOf(row);
          if (curIdx === -1) return;
          if (e.key === 'ArrowUp' && curIdx > 0) {
            e.preventDefault();
            swapRowData(rows[curIdx], rows[curIdx - 1]);
            const prevInp = rows[curIdx - 1].querySelector('.route-station-input');
            if (prevInp) prevInp.focus();
          } else if (e.key === 'ArrowDown' && curIdx < rows.length - 1) {
            e.preventDefault();
            swapRowData(rows[curIdx], rows[curIdx + 1]);
            const nextInp = rows[curIdx + 1].querySelector('.route-station-input');
            if (nextInp) nextInp.focus();
          }
        }
      });
    }
  }

  // =======================================================
  // ヘボン式ローマ字安全変換 & 駅英語名取得ヘルパー
  // =======================================================
  const KANA_HEPBURN_MAP = {
    'あ': 'a', 'い': 'i', 'う': 'u', 'え': 'e', 'お': 'o',
    'か': 'ka', 'き': 'ki', 'く': 'ku', 'け': 'ke', 'こ': 'ko',
    'さ': 'sa', 'し': 'shi', 'す': 'su', 'せ': 'se', 'そ': 'so',
    'た': 'ta', 'ち': 'chi', 'つ': 'tsu', 'て': 'te', 'と': 'to',
    'な': 'na', 'に': 'ni', 'ぬ': 'nu', 'ね': 'ne', 'の': 'no',
    'は': 'ha', 'ひ': 'hi', 'ふ': 'fu', 'へ': 'he', 'ほ': 'ho',
    'ま': 'ma', 'み': 'mi', 'む': 'mu', 'め': 'me', 'も': 'mo',
    'や': 'ya', 'ゆ': 'yu', 'よ': 'yo',
    'ら': 'ra', 'り': 'ri', 'る': 'ru', 'れ': 're', 'ろ': 'ro',
    'わ': 'wa', 'を': 'o', 'ん': 'n',
    'が': 'ga', 'ぎ': 'gi', 'ぐ': 'gu', 'げ': 'ge', 'ご': 'go',
    'ざ': 'za', 'じ': 'ji', 'ず': 'zu', 'ぜ': 'ze', 'ぞ': 'zo',
    'だ': 'da', 'ぢ': 'ji', 'づ': 'zu', 'で': 'de', 'ど': 'do',
    'ば': 'ba', 'び': 'bi', 'ぶ': 'bu', 'べ': 'be', 'ぼ': 'bo',
    'ぱ': 'pa', 'ぴ': 'pi', 'ぷ': 'pu', 'ぺ': 'pe', 'ぽ': 'po',
    'きゃ': 'kya', 'きゅ': 'kyu', 'きょ': 'kyo',
    'ぎゃ': 'gya', 'ぎゅ': 'gyu', 'ぎょ': 'gyo',
    'しゃ': 'sha', 'しゅ': 'shu', 'しょ': 'sho',
    'じゃ': 'ja', 'じゅ': 'ju', 'じょ': 'jo',
    'ちゃ': 'cha', 'ちゅ': 'chu', 'ちょ': 'cho',
    'ぢゃ': 'ja', 'ぢゅ': 'ju', 'ぢょ': 'jo',
    'にゃ': 'nya', 'にゅ': 'nyu', 'にょ': 'nyo',
    'ひゃ': 'hya', 'ひゅ': 'hyu', 'ひょ': 'hyo',
    'びゃ': 'bya', 'びゅ': 'byu', 'びょ': 'byo',
    'ぴゃ': 'pya', 'ぴゅ': 'pyu', 'ぴょ': 'pyo',
    'みゃ': 'mya', 'みゅ': 'myu', 'みょ': 'myo',
    'りゃ': 'rya', 'りゅ': 'ryu', 'りょ': 'ryo',
    'ふぁ': 'fa', 'ふぃ': 'fi', 'ふぇ': 'fe', 'ふぉ': 'fo',
    'てぃ': 'ti', 'でぃ': 'di', 'ヴ': 'v'
  };

  function kanaToHepburnSafe(kana) {
    if (!kana) return '';
    let k = kana.replace(/[\u30a1-\u30f6]/g, m => String.fromCharCode(m.charCodeAt(0) - 0x60));
    let res = '';
    let i = 0;
    while (i < k.length) {
      if (i + 1 < k.length) {
        const two = k.slice(i, i + 2);
        if (KANA_HEPBURN_MAP[two]) {
          res += KANA_HEPBURN_MAP[two];
          i += 2;
          continue;
        }
      }
      const c = k[i];
      if (c === 'っ') {
        if (i + 1 < k.length) {
          const nextTwo = k.slice(i + 1, i + 3);
          const nextOne = k[i + 1];
          let nextR = KANA_HEPBURN_MAP[nextTwo] || KANA_HEPBURN_MAP[nextOne] || '';
          if (nextR.startsWith('ch')) res += 't';
          else if (nextR) res += nextR[0];
        }
        i++;
        continue;
      }
      if (c === 'ー') {
        i++;
        continue;
      }
      if (c === 'う' && i > 0 && ['o', 'u'].includes(res.slice(-1))) {
        i++;
        continue;
      }
      if (c === 'お' && i > 0 && res.slice(-1) === 'o') {
        i++;
        continue;
      }
      if (KANA_HEPBURN_MAP[c]) {
        res += KANA_HEPBURN_MAP[c];
      } else {
        res += c;
      }
      i++;
    }
    res = res.replace(/nb/g, 'mb').replace(/np/g, 'mp').replace(/nm/g, 'mm');
    if (res) res = res.charAt(0).toUpperCase() + res.slice(1);
    return res;
  }

  function getStationEnName(stOrId) {
    if (!stOrId) return '';
    const st = typeof stOrId === 'string' ? STATIONS[stOrId] : stOrId;
    if (!st) return '';
    // st.en に日本語（ひらがな・カタカナ・漢字等）が含まれず空でない場合はそのまま使用
    if (st.en && !/[^\x00-\x7F]/.test(st.en)) {
      return st.en;
    }
    // 万一 st.en に日本語が残っているか空の場合は st.kana または st.name からヘボン式ローマ字へ安全に変換
    const fallbackSource = (st.kana && !/[\u4e00-\u9faf]/.test(st.kana)) ? st.kana : (st.name || '');
    return kanaToHepburnSafe(fallbackSource) || st.en || st.name || '';
  }

  // 駅の優先度スコア・局所密度（疎密）の事前計算 (起動時に1回のみ高速実行)
  // 地図ドラッグ時に毎回計算するのを廃止し、同じズーム度なら駅名表示が絶対にブレない決定論的仕様を実現
  function precomputeStationScores() {
    const stations = Object.values(STATIONS);
    if (!stations.length) return;

    // 路線の終端駅セットを構築
    const terminalIds = new Set();
    if (Array.isArray(LINES)) {
      for (let i = 0; i < LINES.length; i++) {
        const line = LINES[i];
        if (line.stations && line.stations.length > 0) {
          terminalIds.add(line.stations[0]);
          terminalIds.add(line.stations[line.stations.length - 1]);
        }
        if (line.branches) {
          for (let b = 0; b < line.branches.length; b++) {
            const br = line.branches[b];
            if (br && br.length > 0) {
              terminalIds.add(br[0]);
              terminalIds.add(br[br.length - 1]);
            }
          }
        }
      }
    }

    const DEG_TO_KM_LAT = 111.32;
    const DEG_TO_RAD = Math.PI / 180;
    function distKm(a, b) {
      const meanLatRad = ((a.lat + b.lat) * 0.5) * DEG_TO_RAD;
      const dx = (a.lng - b.lng) * DEG_TO_KM_LAT * Math.cos(meanLatRad);
      const dy = (a.lat - b.lat) * DEG_TO_KM_LAT;
      return Math.sqrt(dx * dx + dy * dy);
    }

    // 経緯度 0.5度グリッドによる高速近傍探索（緯度cos補正付き実距離km）
    const grid = new Map();
    stations.forEach(st => {
      const gx = Math.floor(st.lng / 0.5);
      const gy = Math.floor(st.lat / 0.5);
      const key = `${gx},${gy}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(st);
    });

    stations.forEach(st => {
      const gx = Math.floor(st.lng / 0.5);
      const gy = Math.floor(st.lat / 0.5);
      let within15Km = 0;
      let within25Km = 0;
      const nearDists = [];

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const cell = grid.get(`${gx + dx},${gy + dy}`);
          if (!cell) continue;
          for (let i = 0; i < cell.length; i++) {
            const o = cell[i];
            if (o.id === st.id) continue;
            const dKm = distKm(st, o);
            if (dKm <= 15) within15Km++;
            if (dKm <= 25) within25Km++;
            nearDists.push(dKm);
          }
        }
      }

      // 極端に孤立した駅（0.5度3x3グリッド内に3駅未満）は全駅から正確な3近傍距離を取得
      if (nearDists.length < 3) {
        nearDists.length = 0;
        for (let i = 0; i < stations.length; i++) {
          const o = stations[i];
          if (o.id === st.id) continue;
          nearDists.push(distKm(st, o));
        }
      }
      nearDists.sort((a, b) => a - b);

      const minDistKm = nearDists.length > 0 ? nearDists[0] : 999;
      const k3Km = nearDists.length >= 3 ? nearDists[2] : (nearDists.length > 0 ? nearDists[nearDists.length - 1] : 999);

      st._minDistKm = minDistKm;
      st._k3Km = k3Km;
      st._within15Km = within15Km;
      st._within25Km = within25Km;
      st._isTerminal = terminalIds.has(st.id);

      const isMega = TIER1_MEGA_HUBS.has(st.id) || TIER1_STATION_NAMES.has(st.name);
      const isTier2 = TIER2_MAJOR_HUBS.has(st.id) || TIER2_STATION_NAMES.has(st.name);
      const isMajor = isMega || isTier2;
      const isLocalHub = TIER3_LOCAL_HUBS.has(st.id);
      const lineCount = st.lines ? st.lines.length : 1;
      const isTransfer = lineCount >= 2;

      // 完全固定の基本優先度スコア
      let baseScore = 0;
      if (isMega) {
        baseScore += 5000;
      } else if (isTier2) {
        baseScore += 3000;
      } else if (isLocalHub) {
        baseScore += 1800;
      } else if (st.hub) {
        baseScore += 1000;
      }

      baseScore += lineCount * 200;
      if (isTransfer) baseScore += 350;
      if (st._isTerminal) baseScore += 450;

      // 孤立度ボーナス（過疎地域・遠距離駅・3近傍が広い駅を優先）
      if (minDistKm >= 20) {
        baseScore += 1200;
      } else if (minDistKm >= 10) {
        baseScore += 800;
      } else if (minDistKm >= 5) {
        baseScore += 400;
      } else if (minDistKm >= 3) {
        baseScore += 150;
      }

      if (k3Km >= 12) {
        baseScore += 450;
      } else if (k3Km >= 7) {
        baseScore += 250;
      } else if (k3Km >= 4.5) {
        baseScore += 100;
      }

      // 完全決定論的なタイブレーカー (駅IDハッシュ 0〜49.9)
      let hash = 0;
      for (let i = 0; i < st.id.length; i++) {
        hash = ((hash << 5) - hash + st.id.charCodeAt(i)) & 0x7fff;
      }
      baseScore += (hash % 50) * 0.1;

      st._isMajorCached = isMajor;
      st._baseScore = baseScore;
    });

    // 空間グリーディ間引きによる dotTier (1〜4) の決定論的割り当て
    // Tier1/Tier2 を初期採用済み集合とし、優先度スコア降順で実距離間隔を満たす一般駅を段階的に採用
    const ACC_CELL_DEG = 0.25;
    const acceptedGrid = new Map();
    function addAccepted(st) {
      const gx = Math.floor(st.lng / ACC_CELL_DEG);
      const gy = Math.floor(st.lat / ACC_CELL_DEG);
      const key = `${gx},${gy}`;
      if (!acceptedGrid.has(key)) acceptedGrid.set(key, []);
      acceptedGrid.get(key).push(st);
    }
    function hasAcceptedWithin(st, minKm) {
      const gx = Math.floor(st.lng / ACC_CELL_DEG);
      const gy = Math.floor(st.lat / ACC_CELL_DEG);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const cell = acceptedGrid.get(`${gx + dx},${gy + dy}`);
          if (!cell) continue;
          for (let i = 0; i < cell.length; i++) {
            if (distKm(st, cell[i]) < minKm) return true;
          }
        }
      }
      return false;
    }

    const localStations = [];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      if (st._isMajorCached) {
        st._dotTier = 0;
        addAccepted(st);
      } else {
        st._dotTier = 0;
        localStations.push(st);
      }
    }

    localStations.sort((a, b) => (b._baseScore - a._baseScore) || (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));

    // dotTier 1: 広域ズーム用 (14km以上離隔、大都市超高密度中心部を除外)
    for (let i = 0; i < localStations.length; i++) {
      const st = localStations[i];
      if (st._within15Km <= 35 && !hasAcceptedWithin(st, 14.0)) {
        st._dotTier = 1;
        addAccepted(st);
      }
    }
    // dotTier 2: 地方・広域中ズーム用 (6.5km以上離隔、大都市中心部を除外)
    for (let i = 0; i < localStations.length; i++) {
      const st = localStations[i];
      if (st._dotTier === 0 && st._within15Km <= 45 && !hasAcceptedWithin(st, 6.5)) {
        st._dotTier = 2;
        addAccepted(st);
      }
    }
    // dotTier 3: 中ズーム用 (2.8km以上離隔)
    for (let i = 0; i < localStations.length; i++) {
      const st = localStations[i];
      if (st._dotTier === 0 && !hasAcceptedWithin(st, 2.8)) {
        st._dotTier = 3;
        addAccepted(st);
      }
    }
    // dotTier 4: 残りの全一般駅
    for (let i = 0; i < localStations.length; i++) {
      const st = localStations[i];
      if (st._dotTier === 0) {
        st._dotTier = 4;
      }
    }
  }

  function updateCompassUI() {
    const btn = document.getElementById('btn-map-compass');
    const needle = document.getElementById('map-compass-needle');
    if (!btn || !needle || !map) return;
    const bearing = map.getBearing() || 0;
    needle.style.transform = `rotate(${-bearing}deg)`;
    btn.classList.toggle('is-rotated', Math.abs(bearing) >= 1);
  }

  // 地図インスタンスの初期化 (MapLibre GL JS - WebGL 連続ベクター描画)
  function initMap() {
    const initialView = PRESETS.kanto;
    map = new maplibregl.Map({
      container: 'map',
      fadeDuration: 0,
      style: {
        version: 8,
        name: 'JR Map Pure Vector',
        glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
        sources: {},
        layers: [
          {
            id: 'background',
            type: 'background',
            paint: {
              'background-color': '#f8fafc'
            }
          }
        ]
      },
      center: initialView.center,
      zoom: initialView.zoom,
      minZoom: 4,
      maxZoom: 18,
      dragRotate: true,
      pitchWithRotate: false,
      touchPitch: false,
      attributionControl: false,
      localIdeographFontFamily: "'Noto Sans JP', 'Hiragino Sans', 'Yu Gothic', 'Meiryo', sans-serif"
    });
    window.JR_MAP = map;

    map.on('rotate', updateCompassUI);
    map.on('rotateend', updateCompassUI);
    updateCompassUI();

    hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: [0, -8],
      className: 'station-hover-popup'
    });

    map.on('load', () => {
      // 主要駅◯コライダー用の完全透明 18x18px 画像を登録
      if (!map.hasImage('station-collider')) {
        const width = 18;
        const height = 18;
        const data = new Uint8Array(width * height * 4); // 全ピクセル RGBA: 0,0,0,0
        map.addImage('station-collider', { width, height, data });
      }
      // 一般駅◯コライダー用の完全透明 10x10px 画像を登録 (icon-padding: 1 で中心半径約 6px)
      if (!map.hasImage('local-station-collider')) {
        const width = 10;
        const height = 10;
        const data = new Uint8Array(width * height * 4);
        map.addImage('local-station-collider', { width, height, data });
      }
      drawBorders();
      updateMapLayers();
      setupMapInteractions();
      updateResponsiveLayerZooms(true);

      // URLからの経路自動復元 (ディープリンク)
      setTimeout(() => {
        if (typeof restoreRouteFromUrl === 'function') {
          restoreRouteFromUrl();
        }
      }, 100);
    });

    // オフライン・CDN障害等でフォント・スタイル読込が失敗した際に1回だけ控えめに通知
    let mapErrorNotified = false;
    map.on('error', (err) => {
      if (mapErrorNotified) return;
      const msg = (err && err.error && err.error.message) ? String(err.error.message) : '';
      if (/font|glyph|style|network|failed to fetch/i.test(msg)) {
        mapErrorNotified = true;
        showToast('一部の地図データの読み込みに失敗しました', 3000);
      }
    });
  }

  const LOCAL_DOT_LAYER_IDS = [
    'local-station-dots-t4',
    'local-station-dots-t3',
    'local-station-dots-t2',
    'local-station-dots-t1'
  ];
  const LOCAL_LABEL_LAYER_IDS = [
    'local-station-labels-t4',
    'local-station-labels-t3',
    'local-station-labels-t2',
    'local-station-labels-t1'
  ];
  const TRANSFER_CONNECTOR_LAYERS = [
    'transfer-connector-casing',
    'transfer-connector-fill'
  ];
  const STATION_DOT_LAYERS = [
    'transfer-platform-dots',
    ...LOCAL_DOT_LAYER_IDS,
    'major-tier2-dots',
    'major-mega-dots'
  ];
  const STATION_COLLIDER_LAYERS = [
    'major-tier2-dot-colliders',
    'major-mega-dot-colliders'
  ];
  const STATION_LABEL_LAYERS = [
    ...LOCAL_LABEL_LAYER_IDS,
    'major-tier2-labels',
    'major-mega-labels'
  ];
  const ALL_STATION_INTERACTIVE_LAYERS = [
    ...STATION_DOT_LAYERS,
    ...STATION_COLLIDER_LAYERS,
    ...STATION_LABEL_LAYERS,
    'reach-stations-circle',
    'reach-stations-base',
    'reach-focus-ring',
    'reach-origin-circle'
  ];

  const ZONE_OVERLAY_HOVER_LAYERS = [
    'city-zones-center-dots',
    'city-zones-border-dots',
    'suburban-border-dots'
  ];

  function getZoneOverlayTooltipAtPoint(point) {
    if (!map || (!STATE.showSuburbanLayer && !STATE.showCityZonesLayer)) return '';
    const activeLayers = ZONE_OVERLAY_HOVER_LAYERS.filter(id => {
      if (!map.getLayer(id)) return false;
      return map.getLayoutProperty(id, 'visibility') !== 'none';
    });
    if (activeLayers.length === 0) return '';
    const features = map.queryRenderedFeatures(point, { layers: activeLayers });
    if (!features || features.length === 0) return '';
    const tips = [];
    const seen = new Set();
    for (const feat of features) {
      const tip = feat.properties && feat.properties.tooltip;
      if (tip && !seen.has(tip)) {
        seen.add(tip);
        tips.push(tip);
      }
    }
    return tips.join('<br>');
  }

  function setupMapInteractions() {
    if (!map) return;

    // 単一のクリックイベントハンドラ（ピン最優先 & 駅優先 & 貫通防止）
    map.on('click', (e) => {
      if (e.defaultPrevented) return;

      // 1. まずルートピン (発・経由・着) の判定 (最優先)
      const pinLayers = ['route-pins-circle', 'route-pins-label'].filter(id => map.getLayer(id));
      if (pinLayers.length > 0) {
        const pinFeatures = map.queryRenderedFeatures(e.point, { layers: pinLayers });
        if (pinFeatures && pinFeatures.length > 0) {
          const stId = pinFeatures[0].properties.stationId;
          if (stId) {
            closeLineBanner();
            selectStation(stId, false);
            return;
          }
        }
      }

      // 2. 次に駅（全駅ドット・全駅名ラベル・全駅コライダー・特例駅ドット）へのヒット判定
      const hitLayers = [...ALL_STATION_INTERACTIVE_LAYERS, ...ZONE_OVERLAY_HOVER_LAYERS].filter(id => {
        return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
      });
      const stationFeatures = map.queryRenderedFeatures(e.point, {
        layers: hitLayers
      });

      if (stationFeatures && stationFeatures.length > 0) {
        const stId = stationFeatures[0].properties.id;
        if (stId) {
          // 開いている路線バナーがあれば閉じる
          closeLineBanner();
          // 地図上の駅クリック時はカメラ移動させず（shouldPan = false）、駅名看板とリングのみ表示
          selectStation(stId, false, { fromMap: true });
          return;
        }
      }

      // 3. 駅・ピンにヒットしなかった場合は余白クリックとしてシートおよび路線バナーを閉じる（路線クリック誤爆なし）
      closeStationSheet();
      closeLineBanner();
      if (ROUTE_STATE.selectedSectionIdx !== -1) {
        clearSectionHighlight();
      }
    });

    // カーソル & ホバーツールチップ (全駅ドット & 全駅名ラベル & 距離・運賃ドット)
    const hoverLayers = [...STATION_DOT_LAYERS, ...STATION_LABEL_LAYERS, 'reach-stations-circle', 'reach-stations-base', 'reach-focus-ring', 'reach-origin-circle'];
    hoverLayers.forEach(layerId => {
      map.on('mousemove', layerId, (e) => {
        if (e.features && e.features.length > 0) {
          map.getCanvas().style.cursor = 'pointer';
          const pinLayers = ['route-pins-circle', 'route-pins-label'].filter(id => map.getLayer(id));
          if (pinLayers.length > 0) {
            const pinHits = map.queryRenderedFeatures(e.point, { layers: pinLayers });
            if (pinHits && pinHits.length > 0 && pinHits[0].properties && pinHits[0].properties.title) {
              const pinCoords = pinHits[0].geometry.coordinates.slice();
              hoverPopup.setLngLat(pinCoords).setHTML(`<div class="station-hover-tooltip">${escapeHtml(pinHits[0].properties.title)}</div>`).addTo(map);
              return;
            }
          }
          const f = e.features[0];
          const coords = f.geometry.coordinates.slice();
          const overlayTip = getZoneOverlayTooltipAtPoint(e.point);
          const reachTip = (!overlayTip && isReachMapActive()) ? getReachTooltipText(f.properties.id) : '';
          const labelHtml = overlayTip || escapeHtml(reachTip || f.properties.name);
          hoverPopup.setLngLat(coords).setHTML(`<div class="station-hover-tooltip">${labelHtml}</div>`).addTo(map);
        }
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
        hoverPopup.remove();
      });
    });
  }

  function initLabelPool() {
    // 互換性スタブ (MapLibre GL JS では GPU Symbol レイヤーが自動処理)
  }

  // =======================================================
  // 1.5 駅都道府県データの自動補正 (国土地理院 行政界ポリゴン判定)
  // =======================================================
  function normalizeStationPrefectures() {
    // 全駅にすでに都道府県名 (pref) が設定済みか高速確認 (設定済みの場合は重厚計算をスキップ)
    let needsNormalization = false;
    for (const stId in STATIONS) {
      if (!STATIONS[stId].pref) {
        needsNormalization = true;
        break;
      }
    }
    if (!needsNormalization) return;

    const topo = TOPO || window.JR_TOPO;
    if (!topo || typeof topojson === 'undefined' || !topo.objects || !topo.objects.japan) return;

    try {
      const geojson = topojson.feature(topo, topo.objects.japan);
      if (!geojson || !geojson.features) return;

      function pointInRing(x, y, ring) {
        let inside = false;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const xi = ring[i][0], yi = ring[i][1];
          const xj = ring[j][0], yj = ring[j][1];
          const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
          if (intersect) inside = !inside;
        }
        return inside;
      }

      function pointInPoly(x, y, coords) {
        if (!pointInRing(x, y, coords[0])) return false;
        for (let h = 1; h < coords.length; h++) {
          if (pointInRing(x, y, coords[h])) return false;
        }
        return true;
      }

      function pointInGeom(x, y, geom) {
        if (geom.type === 'Polygon') {
          return pointInPoly(x, y, geom.coordinates);
        } else if (geom.type === 'MultiPolygon') {
          for (let p = 0; p < geom.coordinates.length; p++) {
            if (pointInPoly(x, y, geom.coordinates[p])) return true;
          }
        }
        return false;
      }

      function distSqToSegment(x, y, x1, y1, x2, y2) {
        const dx = x2 - x1, dy = y2 - y1;
        if (dx === 0 && dy === 0) {
          const ddx = x - x1, ddy = y - y1;
          return ddx * ddx + ddy * ddy;
        }
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
        const px = x1 + t * dx, py = y1 + t * dy;
        const ex = x - px, ey = y - py;
        return ex * ex + ey * ey;
      }

      function distSqToGeom(x, y, geom) {
        let minD = Infinity;
        const checkRings = (rings) => {
          for (let r = 0; r < rings.length; r++) {
            const ring = rings[r];
            for (let i = 0; i < ring.length - 1; i++) {
              const d = distSqToSegment(x, y, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
              if (d < minD) minD = d;
            }
          }
        };
        if (geom.type === 'Polygon') {
          checkRings(geom.coordinates);
        } else if (geom.type === 'MultiPolygon') {
          for (let p = 0; p < geom.coordinates.length; p++) {
            checkRings(geom.coordinates[p]);
          }
        }
        return minD;
      }

      const prefList = geojson.features.map(f => {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        const updateBBox = (ring) => {
          for (let i = 0; i < ring.length; i++) {
            const x = ring[i][0], y = ring[i][1];
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        };

        if (f.geometry.type === 'Polygon') {
          f.geometry.coordinates.forEach(updateBBox);
        } else if (f.geometry.type === 'MultiPolygon') {
          f.geometry.coordinates.forEach(poly => poly.forEach(updateBBox));
        }

        return {
          name: f.properties.nam_ja,
          minX, minY, maxX, maxY,
          geom: f.geometry
        };
      });

      const unassigned = [];
      for (const stId in STATIONS) {
        const st = STATIONS[stId];
        const x = st.lng, y = st.lat;
        let matched = false;
        for (let i = 0; i < prefList.length; i++) {
          const p = prefList[i];
          if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) continue;
          if (pointInGeom(x, y, p.geom)) {
            st.pref = p.name;
            matched = true;
            break;
          }
        }
        if (!matched) {
          unassigned.push(st);
        }
      }

      // 沿岸部・埋立地等のフォールバック判定 (最寄り境界線)
      unassigned.forEach(st => {
        const x = st.lng, y = st.lat;
        let bestPref = null;
        let bestDist = Infinity;
        for (let i = 0; i < prefList.length; i++) {
          const p = prefList[i];
          if (x < p.minX - 1.0 || x > p.maxX + 1.0 || y < p.minY - 1.0 || y > p.maxY + 1.0) continue;
          const d = distSqToGeom(x, y, p.geom);
          if (d < bestDist) {
            bestDist = d;
            bestPref = p.name;
          }
        }
        if (bestPref) {
          st.pref = bestPref;
        }
      });
    } catch (e) {
      console.warn('Failed to normalize station prefectures:', e);
    }
  }

  // =======================================================
  // 2. リアル行政境界線 & 海岸線の描画 (国土地理院データ - MapLibre GeoJSON)
  // =======================================================
  function drawBorders() {
    if (!map) return;
    const topo = TOPO || window.JR_TOPO;
    if (!topo || typeof topojson === "undefined") {
      console.warn("JR_TOPO or topojson-client is not loaded.");
      return;
    }

    // 1. 陸地ポリゴン (全国47都道府県のリアルな陸地輪郭・海岸線)
    const landGeoJSON = topojson.feature(topo, topo.objects.japan);
    if (!map.getSource("land-source")) {
      map.addSource("land-source", {
        type: "geojson",
        data: landGeoJSON
      });

      map.addLayer({
        id: "land-fill",
        type: "fill",
        source: "land-source",
        paint: {
          "fill-color": "#ffffff",
          "fill-opacity": 0.95
        }
      });

      map.addLayer({
        id: "land-border",
        type: "line",
        source: "land-source",
        paint: {
          "line-color": "#94a3b8",
          "line-width": 1.0,
          "line-opacity": 0.8
        }
      });
    }

    // 2. 都道府県境界線 (内側のリアル県境のみを抽出して破線描画)
    const interiorMesh = topojson.mesh(topo, topo.objects.japan, (a, b) => a !== b);
    const borderGeoJSON = {
      type: "Feature",
      properties: {},
      geometry: interiorMesh
    };

    if (!map.getSource("borders-source")) {
      map.addSource("borders-source", {
        type: "geojson",
        data: borderGeoJSON
      });

      map.addLayer({
        id: "prefecture-border",
        type: "line",
        source: "borders-source",
        paint: {
          "line-color": "#64748b",
          "line-width": 1.0,
          "line-dasharray": [2.5, 3.5],
          "line-opacity": 0.65
        }
      });
    }
  }

  // =======================================================
  // 3. 線路描画 & 並走オフセット処理 (国土交通省公式データ準拠)
  // =======================================================
  function offsetLineMeters(points, offsetMeters) {
    if (!offsetMeters || points.length < 2) return points;
    const latLen = 111000;
    const result = [];
    const n = points.length;

    for (let i = 0; i < n; i++) {
      const lat = points[i][0];
      const lng = points[i][1];
      const lngLen = 111000 * Math.cos(lat * Math.PI / 180);

      let dx = 0, dy = 0;
      if (i > 0) {
        dx += (lng - points[i - 1][1]) * lngLen;
        dy += (lat - points[i - 1][0]) * latLen;
      }
      if (i < n - 1) {
        dx += (points[i + 1][1] - lng) * lngLen;
        dy += (points[i + 1][0] - lat) * latLen;
      }

      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      const newLat = lat + (ny * offsetMeters) / latLen;
      const newLng = lng + (nx * offsetMeters) / lngLen;
      result.push([newLat, newLng]);
    }
    return result;
  }

  function cleanLineName(name) {
    if (!name) return "";
    return name.replace(/\([^)]*\)/g, "").replace(/（[^）]*）/g, "").trim();
  }

  function pointToSegmentDistKm(lat, lng, aLat, aLng, bLat, bLng) {
    const kx = 111.32 * Math.cos(lat * Math.PI / 180);
    const ky = 110.574;
    const ax = (aLng - lng) * kx, ay = (aLat - lat) * ky;
    const bx = (bLng - lng) * kx, by = (bLat - lat) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0) return Math.hypot(ax, ay);
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    return Math.hypot(ax + t * dx, ay + t * dy);
  }

  function isPointNearTrackChains(lat, lng, chains, thresholdKm) {
    const latMargin = thresholdKm / 110.574;
    const lngMargin = thresholdKm / (111.32 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    for (let ci = 0; ci < chains.length; ci++) {
      const ch = chains[ci];
      for (let i = 0; i < ch.length - 1; i++) {
        const aLat = ch[i][0], aLng = ch[i][1];
        const bLat = ch[i + 1][0], bLng = ch[i + 1][1];
        if (lat < Math.min(aLat, bLat) - latMargin || lat > Math.max(aLat, bLat) + latMargin) continue;
        if (lng < Math.min(aLng, bLng) - lngMargin || lng > Math.max(aLng, bLng) + lngMargin) continue;
        if (pointToSegmentDistKm(lat, lng, aLat, aLng, bLat, bLng) <= thresholdKm) return true;
      }
    }
    return false;
  }

  /**
   * 路線の線路ポリライン座標（[lat, lng]配列のリスト）を解決し、
   * TRACKSデータに支線や一部区間が欠落している場合でも stations / branches から自動補完する。
   */
  function resolveLineLatLngChains(line, tracks) {
    if (!line) return [];
    const trackMap = tracks || (typeof window !== 'undefined' && window.JR_TRACKS) || {};
    const rawTrackChains = trackMap[line.id];
    const offsetMeters = line.trackOffset || 0;
    const baseChains = [];

    if (rawTrackChains && rawTrackChains.length > 0) {
      for (let i = 0; i < rawTrackChains.length; i++) {
        const latlngs = rawTrackChains[i].map(pt => (pt[0] > 90 ? [pt[1], pt[0]] : pt));
        if (latlngs.length >= 2) baseChains.push(latlngs);
      }
    }

    const fallbackChains = [];
    if (baseChains.length === 0) {
      const seqs = line.trackPath ? [line.trackPath] : [line.stations || [], ...(line.branches || [])];
      seqs.forEach(seq => {
        const pts = [];
        for (let i = 0; i < seq.length; i++) {
          const st = STATIONS[seq[i]];
          if (st) pts.push([st.lat, st.lng]);
        }
        if (pts.length >= 2) fallbackChains.push(pts);
      });
    } else {
      const THRESHOLD_KM = 0.8;
      const nearCache = new Map();
      const isCovered = (st) => {
        if (nearCache.has(st.id)) return nearCache.get(st.id);
        const ok = isPointNearTrackChains(st.lat, st.lng, baseChains, THRESHOLD_KM);
        nearCache.set(st.id, ok);
        return ok;
      };
      const seqs = [line.stations || [], ...(line.branches || [])];
      seqs.forEach(seq => {
        let run = [];
        for (let i = 0; i < seq.length - 1; i++) {
          const u = STATIONS[seq[i]];
          const v = STATIONS[seq[i + 1]];
          if (!u || !v) continue;
          if (!isCovered(u) || !isCovered(v)) {
            if (run.length === 0) run.push([u.lat, u.lng]);
            run.push([v.lat, v.lng]);
          } else if (run.length >= 2) {
            fallbackChains.push(run);
            run = [];
          } else {
            run = [];
          }
        }
        if (run.length >= 2) fallbackChains.push(run);
      });
    }

    const allChains = [...baseChains, ...fallbackChains];
    if (offsetMeters === 0) return allChains;
    return allChains.map(latlngs => offsetLineMeters(latlngs, offsetMeters));
  }

  // 路線名ラベル用ポリラインの結合（ガイドパス生成）
  function buildSmoothedLineLabelFeatures(lines, tracks) {
    const labelFeatures = [];

    function distSq(p1, p2) {
      return (p1[0] - p2[0]) ** 2 + (p1[1] - p2[1]) ** 2;
    }

    function calcChainLength(pts) {
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += Math.sqrt(distSq(pts[i - 1], pts[i]));
      }
      return total;
    }

    // 急激な折り返し（Uターン結合）防止チェック（内積 < -0.5 で約120度以上の急旋回を検出）
    function isSharpTurn(pPrev, pJoint, pNext) {
      if (!pPrev || !pJoint || !pNext) return false;
      const v1x = pJoint[0] - pPrev[0], v1y = pJoint[1] - pPrev[1];
      const v2x = pNext[0] - pJoint[0], v2y = pNext[1] - pJoint[1];
      const l1 = Math.sqrt(v1x * v1x + v1y * v1y);
      const l2 = Math.sqrt(v2x * v2x + v2y * v2y);
      if (l1 === 0 || l2 === 0) return false;
      const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
      return dot < -0.5;
    }

    function mergeChains(chains, maxDistDeg = 0.003) {
      if (!chains || chains.length <= 1) return chains ? chains.map(c => [...c]) : [];
      const maxD2 = maxDistDeg * maxDistDeg;
      let pool = chains.map(c => [...c]);
      const merged = [];

      while (pool.length > 0) {
        pool.sort((a, b) => b.length - a.length);
        let current = pool.shift();
        let extended = true;

        while (extended) {
          extended = false;
          const head = current[0];
          const tail = current[current.length - 1];

          for (let i = 0; i < pool.length; i++) {
            const candidate = pool[i];
            const cHead = candidate[0];
            const cTail = candidate[candidate.length - 1];

            if (distSq(tail, cHead) <= maxD2) {
              if (current.length >= 2 && candidate.length >= 2 && isSharpTurn(current[current.length - 2], tail, candidate[1])) {
                continue;
              }
              current.push(...candidate.slice(1));
              pool.splice(i, 1);
              extended = true;
              break;
            } else if (distSq(tail, cTail) <= maxD2) {
              if (current.length >= 2 && candidate.length >= 2 && isSharpTurn(current[current.length - 2], tail, candidate[candidate.length - 2])) {
                continue;
              }
              current.push(...candidate.slice(0, -1).reverse());
              pool.splice(i, 1);
              extended = true;
              break;
            } else if (distSq(head, cTail) <= maxD2) {
              if (candidate.length >= 2 && current.length >= 2 && isSharpTurn(candidate[candidate.length - 2], head, current[1])) {
                continue;
              }
              current.unshift(...candidate.slice(0, -1));
              pool.splice(i, 1);
              extended = true;
              break;
            } else if (distSq(head, cHead) <= maxD2) {
              if (candidate.length >= 2 && current.length >= 2 && isSharpTurn(candidate[1], head, current[1])) {
                continue;
              }
              current.unshift(...candidate.slice(1).reverse());
              pool.splice(i, 1);
              extended = true;
              break;
            }
          }
        }
        merged.push(current);
      }
      return merged;
    }

    lines.forEach(line => {
      const rawChains = resolveLineLatLngChains(line, tracks);
      if (rawChains.length === 0) return;

      const lnglatChains = rawChains.map(chain => chain.map(pt => [pt[1], pt[0]]));
      const mergedChains = mergeChains(lnglatChains, 0.003);

      const cName = cleanLineName(line.name);
      const isShinkansen = line.category === "shinkansen";
      const isMainLine = line.category === "main" || line.category === "kanto-main" || isShinkansen;

      mergedChains.forEach((chain, cIdx) => {
        const len = calcChainLength(chain);
        if (mergedChains.length > 1 && len < 0.015) return;

        // ガイドパスは実線路の座標をそのまま保持（乖離0m）。
        // ズームに応じた動的簡略化は MapLibre ソースの tolerance: 2.5 に委ねる。
        if (chain.length >= 2) {
          const sortKey = isShinkansen ? 100 : (isMainLine ? 250 : 500);

          labelFeatures.push({
            type: "Feature",
            id: "label-" + line.id + "-" + cIdx,
            properties: {
              lineId: line.id,
              name: cName,
              fullName: line.name,
              color: line.color,
              isShinkansen: isShinkansen,
              category: line.category || "other",
              sortKey: sortKey
            },
            geometry: {
              type: "LineString",
              coordinates: chain
            }
          });
        }
      });
    });

    return labelFeatures;
  }

  // =======================================================
  // 3.5 特例エリア（大都市近郊区間・特定都区市内）Polygon GeoJSON 構築 & レイヤー制御
  // =======================================================
  const SUBURBAN_AREA_COLORS = {
    tokyo: '#0ea5e9',
    osaka: '#f97316',
    sendai: '#10b981',
    niigata: '#8b5cf6',
    fukuoka: '#ef4444'
  };

  const CITY_ZONE_COLORS = {
    yamanote: '#16a34a',
    tokyo: '#2563eb',
    yokohama: '#06b6d4',
    sapporo: '#0ea5e9',
    sendai: '#10b981',
    nagoya: '#f59e0b',
    kyoto: '#8b5cf6',
    osaka: '#ec4899',
    kobe: '#f97316',
    hiroshima: '#ef4444',
    kitakyushu: '#14b8a6',
    fukuoka: '#e11d48'
  };

  function getZoneEngineRefs() {
    const fareEngine = (typeof window !== 'undefined' && window.JR_FARE_ENGINE)
      ? window.JR_FARE_ENGINE
      : (typeof require !== 'undefined' ? require('./fare-engine.js') : null);
    const fareRulesData = (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA)
      ? window.JR_FARE_RULES_DATA
      : (typeof require !== 'undefined' ? require('./data/fare-rules-data.js') : null);
    const routeEngine = (typeof window !== 'undefined' && window.JR_ROUTE_ENGINE)
      ? window.JR_ROUTE_ENGINE
      : (typeof require !== 'undefined' ? require('./route-engine.js') : null);
    const tracks = (typeof window !== 'undefined' && window.JR_TRACKS)
      ? window.JR_TRACKS
      : (typeof require !== 'undefined' ? (require('./data/tracks.js').JR_TRACKS || {}) : {});
    return { fareEngine, fareRulesData, routeEngine, tracks };
  }

  function hasConventionalOutsideNeighbor(stId, stationSet, lineById) {
    const adj = adjacentIndex.get(stId) || {};
    for (const [lid, dirs] of Object.entries(adj)) {
      if (lid.startsWith('shinkansen-') || (lineById[lid] && lineById[lid].category === 'shinkansen')) continue;
      const neighbors = [...(dirs.prev || []), ...(dirs.next || [])];
      if (neighbors.some(nbId => !stationSet.has(nbId))) {
        return true;
      }
    }
    return false;
  }

  /**
   * 路線チェーン内の隣接駅ペア (u, v) が両方とも stationSet に含まれる連続区間を
   * 実線路座標（getSegmentCoords）で連結し、[lng, lat] 座標配列のリストを返す
   */
  function extractLineSegmentsCoords(line, stationSet, tracks, routeEngine, minSegTrackKm = 0) {
    const coordChains = [];
    if (!line || !routeEngine || !routeEngine.getSegmentCoords) return coordChains;

    const offsetMeters = line.trackOffset || 0;
    const chains = [line.stations, ...(line.branches || [])];

    chains.forEach(stIds => {
      if (!stIds || stIds.length < 2) return;
      const pairs = [];
      for (let i = 0; i < stIds.length - 1; i++) {
        pairs.push([stIds[i], stIds[i + 1]]);
      }
      if (line.isLoop && stIds.length > 2 && stIds[0] !== stIds[stIds.length - 1]) {
        pairs.push([stIds[stIds.length - 1], stIds[0]]);
      }

      let currentCoords = [];
      const flushRun = () => {
        if (currentCoords.length >= 2) {
          coordChains.push(currentCoords);
        }
        currentCoords = [];
      };

      for (const [u, v] of pairs) {
        if (stationSet.has(u) && stationSet.has(v)) {
          const stU = STATIONS[u], stV = STATIONS[v];
          if (!stU || !stV) {
            flushRun();
            continue;
          }
          let rawSeg = null;
          if (minSegTrackKm > 0) {
            const dKm = Math.hypot((stU.lat - stV.lat) * 111.13, (stU.lng - stV.lng) * 91.0);
            if (dKm < minSegTrackKm) {
              rawSeg = [[stU.lat, stU.lng], [stV.lat, stV.lng]];
            }
          }
          if (!rawSeg) {
            rawSeg = routeEngine.getSegmentCoords(tracks, STATIONS, line.id, u, v, LINES);
          }
          if (!rawSeg || rawSeg.length < 2) {
            flushRun();
            continue;
          }
          const latlngs = rawSeg.map(pt => (pt[0] > 90 ? [pt[1], pt[0]] : pt));
          const offsetLatLngs = offsetMeters !== 0 ? offsetLineMeters(latlngs, offsetMeters) : latlngs;
          const lnglats = offsetLatLngs.map(pt => [pt[1], pt[0]]);

          if (currentCoords.length === 0) {
            currentCoords.push(...lnglats);
          } else {
            const last = currentCoords[currentCoords.length - 1];
            const first = lnglats[0];
            if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.01) {
              currentCoords.push(...lnglats.slice(1));
            } else {
              flushRun();
              currentCoords.push(...lnglats);
            }
          }
        } else {
          flushRun();
        }
      }
      flushRun();
    });

    return coordChains;
  }

  function isValidJapanLngLat(pt) {
    return Array.isArray(pt) && pt.length >= 2 &&
      Number.isFinite(pt[0]) && Number.isFinite(pt[1]) &&
      pt[0] >= 122 && pt[0] <= 154 &&
      pt[1] >= 20 && pt[1] <= 47;
  }

  function filterPointsByMedianRadius(points, maxDistKm = 450) {
    const valid = (points || []).filter(isValidJapanLngLat);
    if (valid.length < 3) return valid;
    const lngs = valid.map(p => p[0]).sort((a, b) => a - b);
    const lats = valid.map(p => p[1]).sort((a, b) => a - b);
    const medLng = lngs[Math.floor(lngs.length / 2)];
    const medLat = lats[Math.floor(lats.length / 2)];
    const kmPerLat = 111.13;
    const kmPerLng = 111.32 * Math.cos(medLat * Math.PI / 180);
    const maxSq = maxDistKm * maxDistKm;
    return valid.filter(p => {
      const dx = (p[0] - medLng) * kmPerLng;
      const dy = (p[1] - medLat) * kmPerLat;
      return (dx * dx + dy * dy) < maxSq;
    });
  }

  let cachedLandPolygons = null;
  function getLandPolygonsCached() {
    if (cachedLandPolygons) return cachedLandPolygons;
    let topo = TOPO || (typeof window !== 'undefined' ? window.JR_TOPO : null);
    let topojsonLib = (typeof window !== 'undefined' && window.topojson) ? window.topojson : null;

    if ((!topo || !topojsonLib) && typeof require !== 'undefined') {
      try {
        if (!topojsonLib) topojsonLib = require('./topojson-client.min.js');
      } catch (e) {}
      try {
        if (!topo) {
          const fs = require('fs');
          const path = require('path');
          const vm = require('vm');
          const code = fs.readFileSync(path.join(__dirname, 'data', 'borders.js'), 'utf8');
          const sandbox = { window: {} };
          vm.runInNewContext(code, sandbox);
          topo = sandbox.window.JR_TOPO;
        }
      } catch (e) {}
    }

    if (!topo || !topo.objects || !topo.objects.japan || !topojsonLib || !topojsonLib.feature) {
      return null;
    }

    const geo = topojsonLib.feature(topo, topo.objects.japan);
    const list = [];
    const features = (geo && geo.type === 'FeatureCollection' && Array.isArray(geo.features))
      ? geo.features
      : (geo ? [geo] : []);

    for (const feat of features) {
      const geom = feat && feat.geometry ? feat.geometry : feat;
      if (!geom) continue;
      const polys = geom.type === 'Polygon' ? [geom.coordinates]
        : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
      for (const poly of polys) {
        if (!poly || !poly[0] || poly[0].length < 3) continue;
        const outer = poly[0];
        let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
        for (let i = 0; i < outer.length; i++) {
          const pt = outer[i];
          if (pt[0] < minLng) minLng = pt[0];
          if (pt[0] > maxLng) maxLng = pt[0];
          if (pt[1] < minLat) minLat = pt[1];
          if (pt[1] > maxLat) maxLat = pt[1];
        }
        list.push({ rings: poly, minLng, maxLng, minLat, maxLat });
      }
    }

    cachedLandPolygons = list;
    return cachedLandPolygons;
  }

  function isPointInLandPolygons(lng, lat, landPolygons) {
    if (!landPolygons || landPolygons.length === 0) return true;
    const pt = [lng, lat];
    for (let i = 0; i < landPolygons.length; i++) {
      const p = landPolygons[i];
      if (lng < p.minLng || lng > p.maxLng || lat < p.minLat || lat > p.maxLat) continue;
      if (pointInRing(pt, p.rings[0])) {
        let inHole = false;
        for (let h = 1; h < p.rings.length; h++) {
          if (pointInRing(pt, p.rings[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  function computeConvexHull(points) {
    if (!points || points.length < 3) return points ? points.slice() : [];
    const sorted = points.slice().sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i];
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }
    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  /**
   * ポリライン [lng, lat] 列を一定間隔（km）でサンプリングして outArr へ追加する
   * （日本国外座標・60km以上の異常ジャンプ線分をスキップ）
   */
  function samplePolylinePointsKm(lnglats, stepKm, kmPerLng, kmPerLat, outArr) {
    if (!lnglats || lnglats.length === 0) return;
    let prevValid = null;
    for (let i = 0; i < lnglats.length; i++) {
      const pt = lnglats[i];
      if (!isValidJapanLngLat(pt)) continue;
      if (!prevValid) {
        outArr.push(pt);
        prevValid = pt;
        continue;
      }
      const dx = (pt[0] - prevValid[0]) * kmPerLng;
      const dy = (pt[1] - prevValid[1]) * kmPerLat;
      const segKm = Math.hypot(dx, dy);
      if (segKm > 60) {
        prevValid = pt;
        continue;
      }
      if (segKm > 0) {
        let distAlong = stepKm;
        while (distAlong < segKm) {
          const t = distAlong / segKm;
          outArr.push([prevValid[0] + (pt[0] - prevValid[0]) * t, prevValid[1] + (pt[1] - prevValid[1]) * t]);
          distAlong += stepKm;
        }
      }
      outArr.push(pt);
      prevValid = pt;
    }
  }

  function pointInRing(pt, ring) {
    const x = pt[0], y = pt[1];
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1];
      const xj = ring[j][0], yj = ring[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function pointInGeoJSONGeometry(pt, geometry) {
    if (!geometry) return false;
    const polys = geometry.type === 'Polygon' ? [geometry.coordinates]
      : (geometry.type === 'MultiPolygon' ? geometry.coordinates : []);
    for (const poly of polys) {
      if (!poly || poly.length === 0) continue;
      if (pointInRing(pt, poly[0])) {
        let inHole = false;
        for (let h = 1; h < poly.length; h++) {
          if (pointInRing(pt, poly[h])) {
            inHole = true;
            break;
          }
        }
        if (!inHole) return true;
      }
    }
    return false;
  }

  function calcRingSignedArea(ring) {
    let area = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
      const p0 = ring[i];
      const p1 = ring[(i + 1) % n];
      area += p0[0] * p1[1] - p1[0] * p0[1];
    }
    return area * 0.5;
  }

  function chaikinSmoothClosedRing(openRing, iterations) {
    let pts = openRing;
    for (let iter = 0; iter < iterations; iter++) {
      const n = pts.length;
      if (n < 3) break;
      const next = [];
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
        next.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
      }
      pts = next;
    }
    return pts;
  }

  /**
   * 凸包 + 空間ハッシュ + Flood Fill + 符号付き距離場 + Marching Squares + Chaikin スムージングで
   * エリア内部を穴なく塗りつぶし、エリア外駅を巻き込まない GeoJSON Polygon / MultiPolygon を生成する
   */
  function buildZoneAreaPolygons(inPoints, outPoints, options = {}) {
    const cleanIn = filterPointsByMedianRadius(inPoints, 450);
    if (cleanIn.length === 0) return null;

    const edgeRadiusKm = options.edgeRadiusKm || options.maxRadiusKm || 5;
    const interiorFillRadiusKm = options.interiorFillRadiusKm || Math.max(edgeRadiusKm * 2, 10);
    const searchCellKm = Math.max(edgeRadiusKm, interiorFillRadiusKm);
    const gridRes = options.gridResolution || 60;
    const smoothIterations = (options.smoothIterations !== undefined) ? options.smoothIterations : 2;
    const landPolygons = options.landPolygons || null;
    const minIslandAreaKm2 = (options.minIslandAreaKm2 !== undefined)
      ? options.minIslandAreaKm2
      : Math.max(0.05, edgeRadiusKm * edgeRadiusKm * 0.05);

    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (let i = 0; i < cleanIn.length; i++) {
      const p = cleanIn[i];
      if (p[0] < minLng) minLng = p[0];
      if (p[0] > maxLng) maxLng = p[0];
      if (p[1] < minLat) minLat = p[1];
      if (p[1] > maxLat) maxLat = p[1];
    }

    const midLat = (minLat + maxLat) * 0.5;
    const kmPerLat = 111.13;
    const kmPerLng = 111.32 * Math.cos(midLat * Math.PI / 180);

    const padKm = edgeRadiusKm * 1.4;
    const padLat = padKm / kmPerLat;
    const padLng = padKm / kmPerLng;

    const gMinLng = minLng - padLng;
    const gMaxLng = maxLng + padLng;
    const gMinLat = minLat - padLat;
    const gMaxLat = maxLat + padLat;

    const cols = gridRes;
    const rows = gridRes;
    const dLng = (gMaxLng - gMinLng) / cols;
    const dLat = (gMaxLat - gMinLat) / rows;

    const cleanOut = [];
    if (outPoints && outPoints.length > 0) {
      const outPadLng = (searchCellKm + padKm) / kmPerLng;
      const outPadLat = (searchCellKm + padKm) / kmPerLat;
      for (let i = 0; i < outPoints.length; i++) {
        const p = outPoints[i];
        if (!isValidJapanLngLat(p)) continue;
        if (p[0] < minLng - outPadLng || p[0] > maxLng + outPadLng ||
            p[1] < minLat - outPadLat || p[1] > maxLat + outPadLat) {
          continue;
        }
        cleanOut.push(p);
      }
    }

    // ステップ1: 凸包（Convex Hull）の算出
    const hullRing = computeConvexHull(cleanIn);
    let hullMinLng = Infinity, hullMaxLng = -Infinity, hullMinLat = Infinity, hullMaxLat = -Infinity;
    for (let i = 0; i < hullRing.length; i++) {
      const p = hullRing[i];
      if (p[0] < hullMinLng) hullMinLng = p[0];
      if (p[0] > hullMaxLng) hullMaxLng = p[0];
      if (p[1] < hullMinLat) hullMinLat = p[1];
      if (p[1] > hullMaxLat) hullMaxLat = p[1];
    }

    // ステップ2: 空間ハッシュ（細粒度セル + リング拡張で searchCellKm まで厳密高速探索）
    const hashCellKm = Math.max(edgeRadiusKm, 3.0);
    const maxHashRings = Math.max(1, Math.ceil(searchCellKm / hashCellKm));

    function buildSpatialHash(points) {
      const cellDegLng = hashCellKm / kmPerLng;
      const cellDegLat = hashCellKm / kmPerLat;
      const mapHash = new Map();
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const gx = Math.floor((p[0] - gMinLng) / cellDegLng);
        const gy = Math.floor((p[1] - gMinLat) / cellDegLat);
        const key = (gx + 32768) * 65536 + (gy + 32768);
        let bucket = mapHash.get(key);
        if (!bucket) {
          bucket = [];
          mapHash.set(key, bucket);
        }
        bucket.push(p);
      }
      return { mapHash, cellDegLng, cellDegLat };
    }

    function queryNearestKmBounded(lng, lat, hashObj, maxRingsLimit) {
      if (!hashObj || hashObj.mapHash.size === 0) return searchCellKm * 2;
      const gx = Math.floor((lng - gMinLng) / hashObj.cellDegLng);
      const gy = Math.floor((lat - gMinLat) / hashObj.cellDegLat);
      let minSq = Infinity;

      for (let ring = 0; ring <= maxRingsLimit; ring++) {
        if (ring === 0) {
          const key = (gx + 32768) * 65536 + (gy + 32768);
          const bucket = hashObj.mapHash.get(key);
          if (bucket) {
            for (let k = 0; k < bucket.length; k++) {
              const p = bucket[k];
              const dx = (p[0] - lng) * kmPerLng;
              const dy = (p[1] - lat) * kmPerLat;
              const dSq = dx * dx + dy * dy;
              if (dSq < minSq) minSq = dSq;
            }
          }
        } else {
          for (let ox = -ring; ox <= ring; ox++) {
            for (let oy = -ring; oy <= ring; oy++) {
              if (Math.abs(ox) !== ring && Math.abs(oy) !== ring) continue;
              const key = (gx + ox + 32768) * 65536 + (gy + oy + 32768);
              const bucket = hashObj.mapHash.get(key);
              if (!bucket) continue;
              for (let k = 0; k < bucket.length; k++) {
                const p = bucket[k];
                const dx = (p[0] - lng) * kmPerLng;
                const dy = (p[1] - lat) * kmPerLat;
                const dSq = dx * dx + dy * dy;
                if (dSq < minSq) minSq = dSq;
              }
            }
          }
          const boundKm = ring * hashCellKm;
          if (minSq <= boundKm * boundKm) break;
        }
      }
      return minSq < Infinity ? Math.sqrt(minSq) : searchCellKm * 2;
    }

    const inHash = buildSpatialHash(cleanIn);
    const outHash = buildSpatialHash(cleanOut);

    // ステップ3: insideMask[r][c] の構築
    const stride = cols + 1;
    const totalNodes = (rows + 1) * stride;
    const insideMask = new Uint8Array(totalNodes);
    const dInArr = new Float32Array(totalNodes);
    const dOutArr = new Float32Array(totalNodes);

    for (let r = 0; r <= rows; r++) {
      const lat = gMinLat + r * dLat;
      const rowOffset = r * stride;
      const isPerimeterRow = (r === 0 || r === rows);
      for (let c = 0; c <= cols; c++) {
        const idx = rowOffset + c;
        if (isPerimeterRow || c === 0 || c === cols) {
          insideMask[idx] = 0;
          dInArr[idx] = searchCellKm;
          dOutArr[idx] = 0;
          continue;
        }

        const lng = gMinLng + c * dLng;
        const inHull = (hullRing.length >= 3 &&
          lng >= hullMinLng && lng <= hullMaxLng &&
          lat >= hullMinLat && lat <= hullMaxLat &&
          pointInRing([lng, lat], hullRing));

        // 高速化: 凸包外で細粒度1リング（edgeRadiusKm超）に無ければ確実に0
        const dIn = queryNearestKmBounded(lng, lat, inHash, inHull ? maxHashRings : 1);
        const dOut = (dIn <= searchCellKm)
          ? queryNearestKmBounded(lng, lat, outHash, maxHashRings)
          : searchCellKm * 2;

        dInArr[idx] = dIn;
        dOutArr[idx] = dOut;

        if (dIn >= dOut * 0.96) {
          insideMask[idx] = 0;
        } else if (dIn <= edgeRadiusKm) {
          insideMask[idx] = 1;
        } else if (inHull && dIn <= interiorFillRadiusKm) {
          insideMask[idx] = landPolygons ? (isPointInLandPolygons(lng, lat, landPolygons) ? 1 : 0) : 1;
        } else {
          insideMask[idx] = 0;
        }
      }
    }

    // ステップ4: 外周 BFS (Flood Fill) で内側の閉じた穴（エリア外駅を含まない穴）を完全に埋める
    const exteriorMask = new Uint8Array(totalNodes);
    const bfsQueue = new Int32Array(totalNodes);
    let qHead = 0;
    let qTail = 0;

    for (let r = 0; r <= rows; r++) {
      for (let c = 0; c <= cols; c++) {
        if (r !== 0 && r !== rows && c !== 0 && c !== cols) continue;
        const idx = r * stride + c;
        if (insideMask[idx] === 0 && exteriorMask[idx] === 0) {
          exteriorMask[idx] = 1;
          bfsQueue[qTail++] = idx;
        }
      }
    }

    while (qHead < qTail) {
      const curIdx = bfsQueue[qHead++];
      const cr = (curIdx / stride) | 0;
      const cc = curIdx - cr * stride;

      if (cr > 0) {
        const nIdx = curIdx - stride;
        if (insideMask[nIdx] === 0 && exteriorMask[nIdx] === 0) { exteriorMask[nIdx] = 1; bfsQueue[qTail++] = nIdx; }
      }
      if (cr < rows) {
        const nIdx = curIdx + stride;
        if (insideMask[nIdx] === 0 && exteriorMask[nIdx] === 0) { exteriorMask[nIdx] = 1; bfsQueue[qTail++] = nIdx; }
      }
      if (cc > 0) {
        const nIdx = curIdx - 1;
        if (insideMask[nIdx] === 0 && exteriorMask[nIdx] === 0) { exteriorMask[nIdx] = 1; bfsQueue[qTail++] = nIdx; }
      }
      if (cc < cols) {
        const nIdx = curIdx + 1;
        if (insideMask[nIdx] === 0 && exteriorMask[nIdx] === 0) { exteriorMask[nIdx] = 1; bfsQueue[qTail++] = nIdx; }
      }
    }

    // エリア外駅が存在するグリッド頂点周辺を事前マーク
    const hasOutNode = new Uint8Array(totalNodes);
    for (let i = 0; i < cleanOut.length; i++) {
      const p = cleanOut[i];
      const oc = Math.floor((p[0] - gMinLng) / dLng);
      const or = Math.floor((p[1] - gMinLat) / dLat);
      for (let dr = 0; dr <= 1; dr++) {
        const rr = or + dr;
        if (rr < 0 || rr > rows) continue;
        for (let dc = 0; dc <= 1; dc++) {
          const cc = oc + dc;
          if (cc < 0 || cc > cols) continue;
          hasOutNode[rr * stride + cc] = 1;
        }
      }
    }

    // 外周から到達できない 0 セルの連結成分ごとに、エリア外駅が含まれなければ insideMask = 1 に反転
    const holeVisited = new Uint8Array(totalNodes);
    for (let idx = 0; idx < totalNodes; idx++) {
      if (insideMask[idx] === 0 && exteriorMask[idx] === 0 && holeVisited[idx] === 0) {
        let compHead = 0;
        let compTail = 0;
        let containsOut = false;
        holeVisited[idx] = 1;
        bfsQueue[compTail++] = idx;

        while (compHead < compTail) {
          const curIdx = bfsQueue[compHead++];
          if (hasOutNode[curIdx]) containsOut = true;
          const cr = (curIdx / stride) | 0;
          const cc = curIdx - cr * stride;

          const tryPush = (nIdx) => {
            if (insideMask[nIdx] === 0 && exteriorMask[nIdx] === 0 && holeVisited[nIdx] === 0) {
              holeVisited[nIdx] = 1;
              bfsQueue[compTail++] = nIdx;
            }
          };
          if (cr > 0) tryPush(curIdx - stride);
          if (cr < rows) tryPush(curIdx + stride);
          if (cc > 0) tryPush(curIdx - 1);
          if (cc < cols) tryPush(curIdx + 1);
        }

        if (!containsOut) {
          for (let k = 0; k < compTail; k++) {
            insideMask[bfsQueue[k]] = 1;
          }
        }
      }
    }

    // ステップ5: 符号付き距離場 field の生成（全点有限値・外周は必ず負値 -edgeRadiusKm）
    const field = new Float64Array(totalNodes);
    for (let r = 0; r <= rows; r++) {
      const rowOffset = r * stride;
      const isPerimeterRow = (r === 0 || r === rows);
      for (let c = 0; c <= cols; c++) {
        const idx = rowOffset + c;
        if (isPerimeterRow || c === 0 || c === cols) {
          field[idx] = -edgeRadiusKm;
        } else if (insideMask[idx] === 1) {
          const diff = (dOutArr[idx] - dInArr[idx]) * 0.5;
          const safeDiff = Number.isFinite(diff) ? diff : edgeRadiusKm;
          field[idx] = Math.max(0.15, Math.min(edgeRadiusKm, safeDiff));
        } else {
          const diff = dInArr[idx] - dOutArr[idx];
          const safeDiff = Number.isFinite(diff) ? diff : edgeRadiusKm;
          field[idx] = -Math.max(0.15, Math.min(edgeRadiusKm, Math.max(0.15, safeDiff)));
        }
      }
    }

    // Marching Squares で val = 0 の等高線セグメント抽出（トポロジーキーで完全連結）
    const MS_TABLE = [
      [],
      [[3, 0]],
      [[0, 1]],
      [[3, 1]],
      [[1, 2]],
      null,
      [[0, 2]],
      [[3, 2]],
      [[2, 3]],
      [[2, 0]],
      null,
      [[2, 1]],
      [[1, 3]],
      [[1, 0]],
      [[0, 3]],
      []
    ];

    const edgeCoords = new Map();
    const edgeAdj = new Map();

    function addAdj(k1, k2) {
      let a1 = edgeAdj.get(k1);
      if (!a1) { a1 = []; edgeAdj.set(k1, a1); }
      a1.push(k2);
      let a2 = edgeAdj.get(k2);
      if (!a2) { a2 = []; edgeAdj.set(k2, a2); }
      a2.push(k1);
    }

    function getEdgeCrossing(r, c, edgeId, v0, v1, v2, v3) {
      let key, x0, y0, x1, y1, va, vb;
      if (edgeId === 0) {
        key = `h_${r}_${c}`;
        va = v0; vb = v1;
        x0 = gMinLng + c * dLng; y0 = gMinLat + r * dLat;
        x1 = x0 + dLng; y1 = y0;
      } else if (edgeId === 1) {
        key = `v_${r}_${c + 1}`;
        va = v1; vb = v2;
        x0 = gMinLng + (c + 1) * dLng; y0 = gMinLat + r * dLat;
        x1 = x0; y1 = y0 + dLat;
      } else if (edgeId === 2) {
        key = `h_${r + 1}_${c}`;
        va = v3; vb = v2;
        x0 = gMinLng + c * dLng; y0 = gMinLat + (r + 1) * dLat;
        x1 = x0 + dLng; y1 = y0;
      } else {
        key = `v_${r}_${c}`;
        va = v0; vb = v3;
        x0 = gMinLng + c * dLng; y0 = gMinLat + r * dLat;
        x1 = x0; y1 = y0 + dLat;
      }
      if (!edgeCoords.has(key)) {
        let t = (va === vb) ? 0.5 : (va / (va - vb));
        if (!Number.isFinite(t)) t = 0.5;
        else if (t < 0.001) t = 0.001;
        else if (t > 0.999) t = 0.999;
        edgeCoords.set(key, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
      }
      return key;
    }

    for (let r = 0; r < rows; r++) {
      const r0 = r * stride;
      const r1 = (r + 1) * stride;
      for (let c = 0; c < cols; c++) {
        const v0 = field[r0 + c];       // BL
        const v1 = field[r0 + c + 1];   // BR
        const v2 = field[r1 + c + 1];   // TR
        const v3 = field[r1 + c];       // TL
        const mask = (v0 >= 0 ? 1 : 0) | (v1 >= 0 ? 2 : 0) | (v2 >= 0 ? 4 : 0) | (v3 >= 0 ? 8 : 0);
        if (mask === 0 || mask === 15) continue;

        let segs;
        if (mask === 5) {
          const centerVal = (v0 + v1 + v2 + v3) * 0.25;
          segs = centerVal >= 0 ? [[0, 1], [2, 3]] : [[3, 0], [1, 2]];
        } else if (mask === 10) {
          const centerVal = (v0 + v1 + v2 + v3) * 0.25;
          segs = centerVal >= 0 ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]];
        } else {
          segs = MS_TABLE[mask];
        }

        for (let s = 0; s < segs.length; s++) {
          const k1 = getEdgeCrossing(r, c, segs[s][0], v0, v1, v2, v3);
          const k2 = getEdgeCrossing(r, c, segs[s][1], v0, v1, v2, v3);
          addAdj(k1, k2);
        }
      }
    }

    // セグメント連結による閉ループ抽出
    const visitedEdges = new Set();
    const rawRings = [];

    for (const startKey of edgeAdj.keys()) {
      if (visitedEdges.has(startKey)) continue;
      const ring = [];
      let curr = startKey;
      let prev = null;

      while (curr && !visitedEdges.has(curr)) {
        visitedEdges.add(curr);
        const pt = edgeCoords.get(curr);
        if (isValidJapanLngLat(pt)) {
          ring.push(pt);
        }
        const nbs = edgeAdj.get(curr) || [];
        let next = null;
        for (let i = 0; i < nbs.length; i++) {
          if (nbs[i] !== prev && !visitedEdges.has(nbs[i])) {
            next = nbs[i];
            break;
          }
        }
        prev = curr;
        curr = next;
      }

      if (ring.length >= 4) {
        rawRings.push(ring);
      }
    }

    // Chaikin スムージング + 面積フィルタ + 外周/穴の階層判定
    const validRings = [];
    for (let i = 0; i < rawRings.length; i++) {
      const smoothed = smoothIterations > 0
        ? chaikinSmoothClosedRing(rawRings[i], smoothIterations)
        : rawRings[i];
      if (smoothed.length < 3) continue;
      const signedArea = calcRingSignedArea(smoothed);
      const areaKm2 = Math.abs(signedArea) * kmPerLng * kmPerLat;
      if (areaKm2 < minIslandAreaKm2) continue;
      validRings.push({
        pts: smoothed,
        signedArea,
        absArea: Math.abs(signedArea)
      });
    }

    if (validRings.length === 0) return null;

    // 面積降順に並べて包含深さから外側リング(CCW)と穴(CW)を整理
    validRings.sort((a, b) => b.absArea - a.absArea);
    const polygons = [];
    const ringMeta = validRings.map(r => ({ ...r, depth: 0, parentPolyIdx: -1 }));

    for (let i = 0; i < ringMeta.length; i++) {
      const cur = ringMeta[i];
      const testPt = cur.pts[0];
      let depth = 0;
      let nearestParentIdx = -1;
      for (let j = 0; j < i; j++) {
        if (pointInRing(testPt, ringMeta[j].pts)) {
          depth++;
          nearestParentIdx = j;
        }
      }
      cur.depth = depth;

      const closed = [...cur.pts, cur.pts[0]];
      if (depth % 2 === 0) {
        // 外側リングは CCW（signedArea > 0）
        if (cur.signedArea < 0) closed.reverse();
        cur.polyIdx = polygons.length;
        polygons.push([closed]);
      } else if (nearestParentIdx >= 0 && ringMeta[nearestParentIdx].polyIdx !== undefined) {
        // 穴リング内にエリア外駅が1つも含まれない場合は穴としてくり抜かず完全ベタ塗りを保証
        let holeHasOutStation = false;
        for (let k = 0; k < cleanOut.length; k++) {
          if (pointInRing(cleanOut[k], cur.pts)) {
            holeHasOutStation = true;
            break;
          }
        }
        if (holeHasOutStation) {
          if (cur.signedArea > 0) closed.reverse();
          polygons[ringMeta[nearestParentIdx].polyIdx].push(closed);
        }
      }
    }

    if (polygons.length === 0) return null;
    if (polygons.length === 1) {
      return { type: 'Polygon', coordinates: polygons[0] };
    }
    return { type: 'MultiPolygon', coordinates: polygons };
  }

  /**
   * ポリゴン内のラベル代表点（最大外側リングの重心がポリゴン内なら重心、外なら最寄り inPoint）を算出
   */
  function computePolygonLabelPoint(geometry, fallbackPoints, preferredCenterPt) {
    if (preferredCenterPt && pointInGeoJSONGeometry(preferredCenterPt, geometry)) {
      return preferredCenterPt;
    }
    const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    if (polys && polys.length > 0 && polys[0][0] && polys[0][0].length >= 3) {
      const ring = polys[0][0];
      let sumX = 0, sumY = 0;
      const len = ring.length - 1;
      for (let i = 0; i < len; i++) {
        sumX += ring[i][0];
        sumY += ring[i][1];
      }
      const centroid = [sumX / len, sumY / len];
      if (pointInGeoJSONGeometry(centroid, geometry)) {
        return centroid;
      }
      // 重心が穴や湾上に落ちた場合は、重心に最も近い inPoint を採用
      if (fallbackPoints && fallbackPoints.length > 0) {
        let bestPt = fallbackPoints[0];
        let bestDist = Infinity;
        for (const p of fallbackPoints) {
          const d = (p[0] - centroid[0]) ** 2 + (p[1] - centroid[1]) ** 2;
          if (d < bestDist && pointInGeoJSONGeometry(p, geometry)) {
            bestDist = d;
            bestPt = p;
          }
        }
        return bestPt;
      }
    }
    return (fallbackPoints && fallbackPoints[0]) || [139.7671, 35.6812];
  }

  function buildSuburbanOverlayGeoJSON() {
    const { fareEngine, routeEngine, tracks } = getZoneEngineRefs();
    if (!fareEngine || !fareEngine.SUBURBAN_DEFINITION || !fareEngine.buildSuburbanStationSets) {
      return { type: 'FeatureCollection', features: [] };
    }
    if (adjacentIndex.size === 0) {
      buildAdjacentStationsIndex();
    }

    const lineById = {};
    LINES.forEach(l => { lineById[l.id] = l; });

    // 在来線駅一覧（エリア外駅の高速抽出用、新幹線単独駅は除外）
    const convStations = [];
    for (const stId in STATIONS) {
      const st = STATIONS[stId];
      if (!st || st.lat == null || st.lng == null) continue;
      const hasConv = st.lines && st.lines.some(lid => !lid.startsWith('shinkansen-') && (!lineById[lid] || lineById[lid].category !== 'shinkansen'));
      if (hasConv) convStations.push(st);
    }

    const landPolygons = getLandPolygonsCached();
    const defMap = fareEngine.SUBURBAN_DEFINITION;
    const stationSets = fareEngine.buildSuburbanStationSets(LINES, STATIONS) || {};
    const features = [];

    for (const [areaKey, def] of Object.entries(defMap)) {
      const areaSet = stationSets[areaKey];
      if (!areaSet) continue;
      const color = SUBURBAN_AREA_COLORS[areaKey] || '#0ea5e9';

      const inPoints = [];
      let sumLat = 0;
      for (const stId of areaSet) {
        const st = STATIONS[stId];
        if (st && isValidJapanLngLat([st.lng, st.lat])) {
          inPoints.push([st.lng, st.lat]);
          sumLat += st.lat;
        }
      }
      if (inPoints.length === 0) continue;

      const avgLat = sumLat / inPoints.length;
      const kmPerLat = 111.13;
      const kmPerLng = 111.32 * Math.cos(avgLat * Math.PI / 180);

      // エリア内路線を数kmおきにサンプリングして駅間ギャップを埋める
      if (def.fullLines) {
        def.fullLines.forEach(lineId => {
          const line = lineById[lineId];
          if (!line || line.category === 'shinkansen') return;
          const lineChains = resolveLineLatLngChains(line, tracks).map(pts => pts.map(pt => [pt[1], pt[0]]));
          lineChains.forEach(chain => samplePolylinePointsKm(chain, 4.0, kmPerLng, kmPerLat, inPoints));
        });
      }

      if (def.boundedLines) {
        Object.keys(def.boundedLines).forEach(lineId => {
          const line = lineById[lineId];
          if (!line || line.category === 'shinkansen') return;
          const chains = extractLineSegmentsCoords(line, areaSet, tracks, routeEngine, 5.0);
          chains.forEach(chain => samplePolylinePointsKm(chain, 4.0, kmPerLng, kmPerLat, inPoints));
        });
      }

      const outPoints = [];
      for (let i = 0; i < convStations.length; i++) {
        const st = convStations[i];
        if (!areaSet.has(st.id) && isValidJapanLngLat([st.lng, st.lat])) {
          outPoints.push([st.lng, st.lat]);
        }
      }

      const geometry = buildZoneAreaPolygons(inPoints, outPoints, {
        edgeRadiusKm: 9.0,
        interiorFillRadiusKm: 42.0,
        gridResolution: 110,
        smoothIterations: 2,
        landPolygons: landPolygons,
        minIslandAreaKm2: 8.0
      });

      if (geometry) {
        features.push({
          type: 'Feature',
          properties: {
            kind: 'area',
            areaKey,
            name: def.name,
            color,
            isYamanote: false
          },
          geometry
        });

        const labelCoord = computePolygonLabelPoint(geometry, inPoints, null);
        features.push({
          type: 'Feature',
          properties: {
            kind: 'area-label',
            areaKey,
            name: def.name,
            color,
            isYamanote: false
          },
          geometry: { type: 'Point', coordinates: labelCoord }
        });
      }

      // 境界駅（Point）の自動検出（ホバーツールチップ維持）
      for (const stId of areaSet) {
        const st = STATIONS[stId];
        if (!st) continue;
        if (hasConventionalOutsideNeighbor(stId, areaSet, lineById)) {
          features.push({
            type: 'Feature',
            properties: {
              kind: 'border',
              id: st.id,
              areaKey,
              areaName: def.name,
              name: st.name,
              color,
              tooltip: `${st.name}（${def.name} 境界駅）`
            },
            geometry: { type: 'Point', coordinates: [st.lng, st.lat] }
          });
        }
      }
    }

    return { type: 'FeatureCollection', features };
  }

  function buildCityZonesOverlayGeoJSON() {
    const { fareEngine, fareRulesData, routeEngine, tracks } = getZoneEngineRefs();
    if (!fareEngine || !fareEngine.isStationInZone || !fareRulesData || !fareRulesData.SPECIFIC_CITY_ZONES) {
      return { type: 'FeatureCollection', features: [] };
    }
    if (adjacentIndex.size === 0) {
      buildAdjacentStationsIndex();
    }

    const lineById = {};
    LINES.forEach(l => { lineById[l.id] = l; });
    const convLines = LINES.filter(l => !l.id.startsWith('shinkansen-') && l.category !== 'shinkansen');
    const zones = fareRulesData.SPECIFIC_CITY_ZONES;

    const convStations = [];
    for (const stId in STATIONS) {
      const st = STATIONS[stId];
      if (!st || st.lat == null || st.lng == null) continue;
      const hasConv = st.lines && st.lines.some(lid => !lid.startsWith('shinkansen-') && (!lineById[lid] || lineById[lid].category !== 'shinkansen'));
      if (hasConv) convStations.push(st);
    }

    // 山手線内を特定都区市内の後に配置して二重構造を視認しやすくする
    const orderedKeys = [
      ...Object.keys(zones).filter(k => k !== 'yamanote'),
      ...(zones.yamanote ? ['yamanote'] : [])
    ];

    const zoneEntries = orderedKeys.map(zoneId => {
      const zone = zones[zoneId];
      const isYamanote = (zoneId === 'yamanote');
      const color = CITY_ZONE_COLORS[zoneId] || (isYamanote ? '#16a34a' : '#2563eb');
      const zoneStationIds = new Set();
      for (const stId in STATIONS) {
        const st = STATIONS[stId];
        if (fareEngine.isStationInZone(st.id, st.name, zone, STATIONS)) {
          zoneStationIds.add(st.id);
        }
      }
      return { zoneId, zone, isYamanote, color, zoneStationIds };
    });

    // 駅ごとの所属ゾーン＆役割を集計（ツールチップ統合用）
    const stationRolesById = new Map();
    zoneEntries.forEach(entry => {
      const { zoneId, zone, isYamanote, zoneStationIds } = entry;
      entry.stationRoleMap = new Map();
      for (const stId of zoneStationIds) {
        const st = STATIONS[stId];
        if (!st) continue;
        let role = 'inner';
        if (st.name === zone.centerName) {
          role = 'center';
        } else if (hasConventionalOutsideNeighbor(stId, zoneStationIds, lineById)) {
          role = 'border';
        }
        entry.stationRoleMap.set(stId, role);
        if (!stationRolesById.has(stId)) stationRolesById.set(stId, []);
        stationRolesById.get(stId).push({ zoneId, displayName: zone.displayName, isYamanote, role });
      }
    });

    function buildZoneStationTooltip(stName, stId, currentZoneName, currentRole) {
      const memberships = stationRolesById.get(stId) || [];
      const centers = memberships.filter(m => m.role === 'center');
      if (centers.length >= 2) {
        return `${stName}（${centers.map(c => c.displayName).join('・')} 中心駅）`;
      }
      if (currentRole === 'center') {
        return `${stName}（${currentZoneName} 中心駅）`;
      }
      if (currentRole === 'border') {
        const extra = memberships.find(m => m.displayName !== currentZoneName);
        return extra
          ? `${stName}（${currentZoneName} 境界駅・${extra.displayName}）`
          : `${stName}（${currentZoneName} 境界駅）`;
      }
      return `${stName}（${currentZoneName}）`;
    }

    const features = [];

    for (const entry of zoneEntries) {
      const { zoneId, zone, isYamanote, color, zoneStationIds, stationRoleMap } = entry;

      const inPoints = [];
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (const stId of zoneStationIds) {
        const st = STATIONS[stId];
        if (!st || !isValidJapanLngLat([st.lng, st.lat])) continue;
        inPoints.push([st.lng, st.lat]);
        if (st.lng < minLng) minLng = st.lng;
        if (st.lng > maxLng) maxLng = st.lng;
        if (st.lat < minLat) minLat = st.lat;
        if (st.lat > maxLat) maxLat = st.lat;
      }
      if (inPoints.length === 0) continue;

      const avgLat = (minLat + maxLat) * 0.5;
      const kmPerLat = 111.13;
      const kmPerLng = 111.32 * Math.cos(avgLat * Math.PI / 180);
      const sampleStepKm = isYamanote ? 0.5 : 1.0;

      // 該当ゾーンをかすめる在来線のみ高速抽出してサンプリング
      const bPad = 0.15;
      convLines.forEach(line => {
        const chains = [line.stations, ...(line.branches || [])];
        let touchesZone = false;
        for (const ch of chains) {
          if (ch && ch.some(id => zoneStationIds.has(id))) {
            touchesZone = true;
            break;
          }
        }
        if (!touchesZone) return;
        const segChains = extractLineSegmentsCoords(line, zoneStationIds, tracks, routeEngine, 2.5);
        segChains.forEach(chain => samplePolylinePointsKm(chain, sampleStepKm, kmPerLng, kmPerLat, inPoints));
      });

      const outPoints = [];
      for (let i = 0; i < convStations.length; i++) {
        const st = convStations[i];
        if (!zoneStationIds.has(st.id) &&
            isValidJapanLngLat([st.lng, st.lat]) &&
            st.lng >= minLng - bPad && st.lng <= maxLng + bPad &&
            st.lat >= minLat - bPad && st.lat <= maxLat + bPad) {
          outPoints.push([st.lng, st.lat]);
        }
      }

      const geometry = buildZoneAreaPolygons(inPoints, outPoints, {
        edgeRadiusKm: isYamanote ? 0.7 : 1.8,
        interiorFillRadiusKm: isYamanote ? 8.0 : 10.0,
        gridResolution: 75,
        smoothIterations: 2,
        landPolygons: null,
        minIslandAreaKm2: isYamanote ? 0.12 : 0.35
      });

      if (geometry) {
        features.push({
          type: 'Feature',
          properties: {
            kind: 'area',
            zoneId,
            name: zone.displayName,
            color,
            isYamanote
          },
          geometry
        });

        // ラベル位置：東京山手線内と東京都区内のラベルが重ならないよう東京都区内は重心、他は中心駅付近または重心
        const centerSt = STATIONS[zone.centerId];
        const preferredPt = (!isYamanote && zoneId !== 'tokyo' && centerSt) ? [centerSt.lng, centerSt.lat] : null;
        const labelCoord = computePolygonLabelPoint(geometry, inPoints, preferredPt);
        features.push({
          type: 'Feature',
          properties: {
            kind: 'area-label',
            zoneId,
            name: zone.displayName,
            color,
            isYamanote
          },
          geometry: { type: 'Point', coordinates: labelCoord }
        });
      }

      for (const stId of zoneStationIds) {
        const st = STATIONS[stId];
        if (!st) continue;
        const role = stationRoleMap.get(stId) || 'inner';
        features.push({
          type: 'Feature',
          properties: {
            kind: 'station',
            id: st.id,
            zoneId,
            zoneName: zone.displayName,
            isYamanote,
            role,
            name: st.name,
            color,
            tooltip: buildZoneStationTooltip(st.name, stId, zone.displayName, role)
          },
          geometry: { type: 'Point', coordinates: [st.lng, st.lat] }
        });
      }
    }

    return { type: 'FeatureCollection', features };
  }

  function bindZoneOverlayHoverEvents(layerIds) {
    if (!map) return;
    layerIds.forEach(layerId => {
      map.on('mousemove', layerId, (e) => {
        if (e.features && e.features.length > 0) {
          map.getCanvas().style.cursor = 'pointer';
          const f = e.features[0];
          const coords = f.geometry.coordinates.slice();
          const overlayTip = getZoneOverlayTooltipAtPoint(e.point) || (f.properties && f.properties.tooltip) || (f.properties && f.properties.name) || '';
          if (overlayTip && hoverPopup) {
            hoverPopup.setLngLat(coords).setHTML(`<div class="station-hover-tooltip">${overlayTip}</div>`).addTo(map);
          }
        }
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
        if (hoverPopup) hoverPopup.remove();
      });
    });
  }

  function ensureSuburbanOverlayLayers() {
    if (!map) return;
    if (!cachedSuburbanGeoJSON) {
      cachedSuburbanGeoJSON = buildSuburbanOverlayGeoJSON();
    }
    if (!map.getSource('suburban-overlay-source')) {
      map.addSource('suburban-overlay-source', {
        type: 'geojson',
        data: cachedSuburbanGeoJSON
      });

      const areaBeforeId = map.getLayer('land-border') ? 'land-border'
        : (map.getLayer('conventional-lines') ? 'conventional-lines' : undefined);

      map.addLayer({
        id: 'suburban-area-fill',
        type: 'fill',
        source: 'suburban-overlay-source',
        filter: ['==', ['get', 'kind'], 'area'],
        layout: {
          'visibility': STATE.showSuburbanLayer ? 'visible' : 'none'
        },
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.16
        }
      }, areaBeforeId);

      map.addLayer({
        id: 'suburban-area-outline',
        type: 'line',
        source: 'suburban-overlay-source',
        filter: ['==', ['get', 'kind'], 'area'],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'visibility': STATE.showSuburbanLayer ? 'visible' : 'none'
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            5, 1.2,
            10, 2.2
          ],
          'line-dasharray': [4, 2],
          'line-opacity': 0.7
        }
      }, areaBeforeId);

      const dotBeforeId = map.getLayer('route-sub-glow') ? 'route-sub-glow' : undefined;
      map.addLayer({
        id: 'suburban-border-dots',
        type: 'circle',
        source: 'suburban-overlay-source',
        minzoom: 6,
        filter: ['==', ['get', 'kind'], 'border'],
        layout: {
          'visibility': STATE.showSuburbanLayer ? 'visible' : 'none'
        },
        paint: {
          'circle-color': '#ffffff',
          'circle-stroke-color': ['get', 'color'],
          'circle-stroke-width': [
            'interpolate', ['linear'], ['zoom'],
            6, 2.0,
            10, 2.8,
            14, 3.5
          ],
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            6, 3.8,
            10, 5.5,
            14, 7.5
          ]
        }
      }, dotBeforeId);

      map.addLayer({
        id: 'suburban-area-labels',
        type: 'symbol',
        source: 'suburban-overlay-source',
        minzoom: 5,
        filter: ['==', ['get', 'kind'], 'area-label'],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': [
            'interpolate', ['linear'], ['zoom'],
            5, 11.5,
            8, 13.5,
            11, 15.0
          ],
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'visibility': STATE.showSuburbanLayer ? 'visible' : 'none'
        },
        paint: {
          'text-color': ['get', 'color'],
          'text-halo-color': '#ffffff',
          'text-halo-width': 3.2,
          'text-opacity': 0.85
        }
      }, dotBeforeId);

      bindZoneOverlayHoverEvents(['suburban-border-dots']);
    }
  }

  function ensureCityZonesOverlayLayers() {
    if (!map) return;
    if (!cachedCityZonesGeoJSON) {
      cachedCityZonesGeoJSON = buildCityZonesOverlayGeoJSON();
    }
    if (!map.getSource('city-zones-source')) {
      map.addSource('city-zones-source', {
        type: 'geojson',
        data: cachedCityZonesGeoJSON
      });

      const areaBeforeId = map.getLayer('land-border') ? 'land-border'
        : (map.getLayer('conventional-lines') ? 'conventional-lines' : undefined);

      map.addLayer({
        id: 'city-zones-area-fill',
        type: 'fill',
        source: 'city-zones-source',
        filter: ['all', ['==', ['get', 'kind'], 'area'], ['!=', ['get', 'isYamanote'], true]],
        layout: {
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.18
        }
      }, areaBeforeId);

      map.addLayer({
        id: 'city-zones-area-outline',
        type: 'line',
        source: 'city-zones-source',
        filter: ['all', ['==', ['get', 'kind'], 'area'], ['!=', ['get', 'isYamanote'], true]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            6, 1.4,
            11, 2.4
          ],
          'line-opacity': 0.85
        }
      }, areaBeforeId);

      map.addLayer({
        id: 'city-zones-yamanote-fill',
        type: 'fill',
        source: 'city-zones-source',
        filter: ['all', ['==', ['get', 'kind'], 'area'], ['==', ['get', 'isYamanote'], true]],
        layout: {
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.28
        }
      }, areaBeforeId);

      map.addLayer({
        id: 'city-zones-yamanote-outline',
        type: 'line',
        source: 'city-zones-source',
        filter: ['all', ['==', ['get', 'kind'], 'area'], ['==', ['get', 'isYamanote'], true]],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 2.2,
          'line-dasharray': [3, 2],
          'line-opacity': 0.9
        }
      }, areaBeforeId);

      const dotBeforeId = map.getLayer('route-sub-glow') ? 'route-sub-glow' : undefined;
      map.addLayer({
        id: 'city-zones-inner-dots',
        type: 'circle',
        source: 'city-zones-source',
        minzoom: 8,
        filter: ['all', ['==', ['get', 'kind'], 'station'], ['==', ['get', 'role'], 'inner']],
        layout: {
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.2,
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            8, 2.4,
            11, 3.6,
            14, 4.8
          ],
          'circle-opacity': 0.85
        }
      }, dotBeforeId);

      map.addLayer({
        id: 'city-zones-border-dots',
        type: 'circle',
        source: 'city-zones-source',
        minzoom: 6,
        filter: ['all', ['==', ['get', 'kind'], 'station'], ['==', ['get', 'role'], 'border']],
        layout: {
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'circle-color': '#ffffff',
          'circle-stroke-color': ['get', 'color'],
          'circle-stroke-width': [
            'interpolate', ['linear'], ['zoom'],
            6, 2.0,
            10, 2.8,
            14, 3.4
          ],
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            6, 3.6,
            10, 5.2,
            14, 7.0
          ]
        }
      }, dotBeforeId);

      map.addLayer({
        id: 'city-zones-center-dots',
        type: 'circle',
        source: 'city-zones-source',
        minzoom: 5,
        filter: ['all', ['==', ['get', 'kind'], 'station'], ['==', ['get', 'role'], 'center']],
        layout: {
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'circle-color': ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2.2,
          'circle-radius': [
            'interpolate', ['linear'], ['zoom'],
            5, ['case', ['==', ['get', 'isYamanote'], true], 3.4, 4.8],
            10, ['case', ['==', ['get', 'isYamanote'], true], 5.2, 7.2],
            14, ['case', ['==', ['get', 'isYamanote'], true], 6.8, 9.2]
          ]
        }
      }, dotBeforeId);

      map.addLayer({
        id: 'city-zones-area-labels',
        type: 'symbol',
        source: 'city-zones-source',
        minzoom: 6.5,
        filter: ['==', ['get', 'kind'], 'area-label'],
        layout: {
          'text-field': ['get', 'name'],
          'text-font': ['Noto Sans Regular'],
          'text-size': [
            'interpolate', ['linear'], ['zoom'],
            6.5, 11.0,
            10, 13.0,
            13, 14.5
          ],
          'text-allow-overlap': false,
          'text-optional': true,
          'text-padding': 6,
          'visibility': STATE.showCityZonesLayer ? 'visible' : 'none'
        },
        paint: {
          'text-color': ['get', 'color'],
          'text-halo-color': '#ffffff',
          'text-halo-width': 3.2,
          'text-opacity': 0.92
        }
      }, dotBeforeId);

      bindZoneOverlayHoverEvents(['city-zones-border-dots', 'city-zones-center-dots']);
    }
  }

  function applyZoneOverlayVisibility() {
    if (!map) return;

    if (STATE.showSuburbanLayer) {
      ensureSuburbanOverlayLayers();
    }
    const subVis = STATE.showSuburbanLayer ? 'visible' : 'none';
    [
      'suburban-area-fill',
      'suburban-area-outline',
      'suburban-border-dots',
      'suburban-area-labels'
    ].forEach(id => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', subVis);
      }
    });

    if (STATE.showCityZonesLayer) {
      ensureCityZonesOverlayLayers();
    }
    const cityVis = STATE.showCityZonesLayer ? 'visible' : 'none';
    [
      'city-zones-area-fill',
      'city-zones-area-outline',
      'city-zones-yamanote-fill',
      'city-zones-yamanote-outline',
      'city-zones-inner-dots',
      'city-zones-border-dots',
      'city-zones-center-dots',
      'city-zones-area-labels'
    ].forEach(id => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', cityVis);
      }
    });

    const btnLayers = document.getElementById('btn-toggle-zone-layers');
    if (btnLayers) {
      btnLayers.classList.toggle('active', !!(STATE.showSuburbanLayer || STATE.showCityZonesLayer));
    }
  }

  function updateShinkansenToggleButtonUI() {
    const show = STATE.showShinkansen !== false;
    const btn = document.getElementById('btn-toggle-shinkansen');
    if (btn) {
      const label = show ? '新幹線非表示' : '新幹線表示';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
      btn.classList.toggle('is-off', !show);
    }
    const legendItem = document.getElementById('legend-item-shinkansen');
    if (legendItem) {
      legendItem.classList.toggle('is-hidden', !show);
    }
  }

  function applyShinkansenVisibility() {
    if (!map) return;
    const show = STATE.showShinkansen !== false;
    const reachActive = isReachMapActive();
    const shinkLineVis = (show && !reachActive) ? 'visible' : 'none';
    ['shinkansen-lines-casing', 'shinkansen-lines-dash'].forEach(id => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', shinkLineVis);
      }
    });

    if (map.getLayer('line-labels')) {
      map.setFilter('line-labels', show ? null : ['!=', ['get', 'isShinkansen'], true]);
    }

    const notShinkOnly = ['!=', ['get', 'isShinkansenOnly'], true];
    getLocalDotTierConfigs(window.innerWidth <= 768).forEach(cfg => {
      const baseFilter = ['all', ['!=', ['get', 'isMajor'], true], ['==', ['get', 'dotTier'], cfg.dotTier]];
      const f = show ? baseFilter : ['all', baseFilter, notShinkOnly];
      if (map.getLayer(cfg.dotLayerId)) map.setFilter(cfg.dotLayerId, f);
      if (map.getLayer(cfg.labelLayerId)) map.setFilter(cfg.labelLayerId, f);
    });

    const tier2Base = ['all', ['==', ['get', 'isMajor'], true], ['!=', ['get', 'isMega'], true]];
    const tier2Filter = show ? tier2Base : ['all', tier2Base, notShinkOnly];
    ['major-tier2-dots', 'major-tier2-dot-colliders', 'major-tier2-labels'].forEach(id => {
      if (map.getLayer(id)) map.setFilter(id, tier2Filter);
    });

    const megaBase = ['==', ['get', 'isMega'], true];
    const megaFilter = show ? megaBase : ['all', megaBase, notShinkOnly];
    ['major-mega-dots', 'major-mega-dot-colliders', 'major-mega-labels'].forEach(id => {
      if (map.getLayer(id)) map.setFilter(id, megaFilter);
    });

    const transferFilter = show ? null : notShinkOnly;
    ['transfer-connector-casing', 'transfer-connector-fill', 'transfer-platform-dots'].forEach(id => {
      if (map.getLayer(id)) map.setFilter(id, transferFilter);
    });

    updateShinkansenToggleButtonUI();
  }

  // =======================================================
  // 4. 路線 & 駅の描画 (MapLibre GL JS WebGL レイヤー)
  // =======================================================
  function updateMapLayers() {
    if (!map) return;

    // --- A. 路線データの準備 ---
    const TRACKS = window.JR_TRACKS || {};
    const lineFeatures = [];
    lineCoordinatesMap.clear();

    LINES.forEach(line => {
      const isShinkansen = line.category === "shinkansen";
      const lineChains = resolveLineLatLngChains(line, TRACKS);
      if (lineChains.length === 0) return;

      const allCoordsForLine = [];
      const cName = cleanLineName(line.name);

      lineChains.forEach((chain, cIdx) => {
        const lnglats = chain.map(pt => [pt[1], pt[0]]);
        if (lnglats.length >= 2) {
          allCoordsForLine.push(...lnglats);
          lineFeatures.push({
            type: "Feature",
            id: line.id + "-" + cIdx,
            properties: {
              lineId: line.id,
              name: cName,
              fullName: line.name,
              color: line.color,
              isShinkansen: isShinkansen,
              category: line.category || "other"
            },
            geometry: {
              type: "LineString",
              coordinates: lnglats
            }
          });
        }
      });

      lineCoordinatesMap.set(line.id, allCoordsForLine);
    });

    const labelFeatures = buildSmoothedLineLabelFeatures(LINES, TRACKS);

    if (!map.getSource("lines-source")) {
      map.addSource("lines-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: lineFeatures
        }
      });

      map.addSource("line-labels-source", {
        type: "geojson",
        tolerance: 2.5,
        data: {
          type: "FeatureCollection",
          features: labelFeatures
        }
      });

      map.addLayer({
        id: "conventional-lines",
        type: "line",
        source: "lines-source",
        filter: ["!=", ["get", "isShinkansen"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            5, 1.2,
            8, 2.4,
            10, 3.4,
            12, 4.6,
            15, 6.8
          ],
          "line-opacity": 0.95
        }
      });

      map.addLayer({
        id: "shinkansen-lines-casing",
        type: "line",
        source: "lines-source",
        filter: ["==", ["get", "isShinkansen"], true],
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["get", "color"],
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            5, 2.0,
            8, 3.8,
            10, 5.2,
            12, 7.0,
            15, 9.5
          ],
          "line-opacity": 1.0
        }
      });

      map.addLayer({
        id: "shinkansen-lines-dash",
        type: "line",
        source: "lines-source",
        filter: ["==", ["get", "isShinkansen"], true],
        layout: {
          "line-cap": "butt",
          "line-join": "round"
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            5, 1.0,
            8, 1.8,
            10, 2.6,
            12, 3.6,
            15, 4.8
          ],
          "line-dasharray": [3, 2.5],
          "line-opacity": 1.0
        }
      });

      // 距離・運賃マップ用 路線グラデーションレイヤー (ベース層 + ハイライト層、初期非表示・路線名ラベル直下)
      if (!map.getSource("reach-lines-source")) {
        map.addSource("reach-lines-source", {
          type: "geojson",
          tolerance: 1.5,
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "reach-lines-unreach",
          type: "line",
          source: "reach-lines-source",
          filter: ["!=", ["get", "reachable"], true],
          layout: {
            "visibility": "none",
            "line-cap": "round",
            "line-join": "round"
          },
          paint: {
            "line-color": "#cbd5e1",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 1.0,
              8, 1.8,
              10, 2.5,
              12, 3.4,
              15, 5.0
            ],
            "line-opacity": 0.25
          }
        });

        map.addLayer({
          id: "reach-lines-base-conventional",
          type: "line",
          source: "reach-lines-source",
          filter: ["all", ["==", ["get", "reachable"], true], ["!=", ["get", "isShinkansen"], true]],
          layout: {
            "visibility": "none",
            "line-cap": "round",
            "line-join": "round"
          },
          paint: {
            "line-color": "#94a3b8",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 1.4,
              8, 2.6,
              10, 3.6,
              12, 4.8,
              15, 7.0
            ],
            "line-opacity": 0.14
          }
        });

        map.addLayer({
          id: "reach-lines-base-shinkansen",
          type: "line",
          source: "reach-lines-source",
          filter: ["all", ["==", ["get", "reachable"], true], ["==", ["get", "isShinkansen"], true]],
          layout: {
            "visibility": "none",
            "line-cap": "round",
            "line-join": "round"
          },
          paint: {
            "line-color": "#94a3b8",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 2.2,
              8, 4.0,
              10, 5.4,
              12, 7.2,
              15, 9.6
            ],
            "line-opacity": 0.14
          }
        });

        map.addLayer({
          id: "reach-lines-conventional",
          type: "line",
          source: "reach-lines-source",
          filter: ["all", ["==", ["get", "reachable"], true], ["!=", ["get", "isShinkansen"], true]],
          layout: {
            "visibility": "none",
            "line-cap": "round",
            "line-join": "round"
          },
          paint: {
            "line-color": "#0ea5e9",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 1.4,
              8, 2.6,
              10, 3.6,
              12, 4.8,
              15, 7.0
            ],
            "line-opacity": 0.92
          }
        });

        map.addLayer({
          id: "reach-lines-shinkansen",
          type: "line",
          source: "reach-lines-source",
          filter: ["all", ["==", ["get", "reachable"], true], ["==", ["get", "isShinkansen"], true]],
          layout: {
            "visibility": "none",
            "line-cap": "round",
            "line-join": "round"
          },
          paint: {
            "line-color": "#0ea5e9",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 2.2,
              8, 4.0,
              10, 5.4,
              12, 7.2,
              15, 9.6
            ],
            "line-opacity": 0.94
          }
        });

        map.addLayer({
          id: "reach-lines-shinkansen-dash",
          type: "line",
          source: "reach-lines-source",
          filter: ["all", ["==", ["get", "reachable"], true], ["==", ["get", "isShinkansen"], true]],
          layout: {
            "visibility": "none",
            "line-cap": "butt",
            "line-join": "round"
          },
          paint: {
            "line-color": "#ffffff",
            "line-width": [
              "interpolate", ["linear"], ["zoom"],
              5, 1.0,
              8, 1.8,
              10, 2.6,
              12, 3.6,
              15, 4.8
            ],
            "line-dasharray": [3, 2.5],
            "line-opacity": 0.85
          }
        });
      }

      map.addLayer({
        id: "line-labels",
        type: "symbol",
        source: "line-labels-source",
        minzoom: 6.5,
        layout: {
          "symbol-placement": "line",
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": [
            "interpolate", ["linear"], ["zoom"],
            6.5, 11.5,
            12, 12.5,
            15, 13.5
          ],
          "text-letter-spacing": 0.1,
          "symbol-spacing": 220,
          "text-max-angle": 65,
          "text-pitch-alignment": "viewport",
          "text-rotation-alignment": "map",
          "text-keep-upright": true,
          "text-allow-overlap": false,
          "text-padding": 8,
          "symbol-sort-key": ["get", "sortKey"]
        },
        paint: {
          "text-color": "#475569",
          "text-halo-color": "#ffffff",
          "text-halo-width": 3.0,
          "text-opacity": [
            "interpolate", ["linear"], ["zoom"],
            6.5, 0,
            7.2, 0.88
          ]
        }
      });
    } else {
      map.getSource("lines-source").setData({
        type: "FeatureCollection",
        features: lineFeatures
      });
      if (map.getSource("line-labels-source")) {
        map.getSource("line-labels-source").setData({
          type: "FeatureCollection",
          features: labelFeatures
        });
      }
    }

    // --- B. 駅データの準備 ---
    // 新幹線と在来線など、物理的にホームが離れた複数路線駅（25m〜400m）の乗換コネクタ・ホーム丸を生成
    function projectPointToLineChains(lat, lng, chains) {
      let best = { d: Infinity, lat, lng };
      if (!chains || chains.length === 0) return best;
      const kx = 111320 * Math.cos(lat * Math.PI / 180);
      const ky = 111320;
      for (let ci = 0; ci < chains.length; ci++) {
        const ch = chains[ci];
        for (let i = 0; i < ch.length - 1; i++) {
          let aLat = ch[i][0], aLng = ch[i][1];
          let bLat = ch[i + 1][0], bLng = ch[i + 1][1];
          if (aLat > 90) { const tmp = aLat; aLat = aLng; aLng = tmp; }
          if (bLat > 90) { const tmp = bLat; bLat = bLng; bLng = tmp; }
          const ax = (aLng - lng) * kx, ay = (aLat - lat) * ky;
          const bx = (bLng - lng) * kx, by = (bLat - lat) * ky;
          const dx = bx - ax, dy = by - ay;
          const l2 = dx * dx + dy * dy;
          const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
          const px = ax + t * dx, py = ay + t * dy;
          const d = Math.hypot(px, py);
          if (d < best.d) {
            best = { d, lat: lat + py / ky, lng: lng + px / kx };
          }
        }
      }
      return best;
    }

    const lineById = {};
    LINES.forEach(l => { lineById[l.id] = l; });

    const transferConnectorFeatures = [];
    const transferPlatformFeatures = [];
    const TRANSFER_MIN_DIST_M = 25;
    const TRANSFER_MAX_DIST_M = 450;
    const TRANSFER_CLUSTER_M = 22;

    const stationFeatures = [];
    for (const stId in STATIONS) {
      const st = STATIONS[stId];
      const isMega = TIER1_MEGA_HUBS.has(st.id) || TIER1_STATION_NAMES.has(st.name);
      const isMajor = isMajorStation(st);
      const tier = isMega ? 1 : (isMajor ? 2 : 3);
      const score = (st._baseScore !== undefined) ? st._baseScore : (isMega ? 5000 : (isMajor ? 3000 : 100));
      const dotTier = (st._dotTier !== undefined) ? st._dotTier : (isMajor ? 0 : 4);
      const stLines = Array.isArray(st.lines) ? st.lines : [];
      const isShinkansenOnly = stLines.length > 0 && stLines.every(lid => {
        if (lid.startsWith('shinkansen-')) return true;
        const l = lineById[lid];
        return !!(l && l.category === 'shinkansen');
      });

      stationFeatures.push({
        type: "Feature",
        id: stId,
        properties: {
          id: st.id,
          name: st.name,
          pref: st.pref || "",
          isMega: isMega,
          isMajor: isMajor,
          isShinkansenOnly: isShinkansenOnly,
          tier: tier,
          dotTier: dotTier,
          score: score
        },
        geometry: {
          type: "Point",
          coordinates: [st.lng, st.lat]
        }
      });

      if (st.lines && st.lines.length >= 2) {
        const kx = 111320 * Math.cos(st.lat * Math.PI / 180);
        const ky = 111320;
        const clusters = [];
        // 新幹線は複数路線が同一ホームで直結して端点が駅中心から離れることがあるため、
        // 最も駅中心に近い1路線のみを代表として評価する（近接済みなら重複コネクタを出さない）
        let bestShink = null;
        let hasCloseShink = false;
        const convProjs = [];
        for (let li = 0; li < st.lines.length; li++) {
          const lid = st.lines[li];
          const chains = TRACKS[lid];
          if (!chains) continue;
          const proj = projectPointToLineChains(st.lat, st.lng, chains);
          if (lid.startsWith('shinkansen-')) {
            if (proj.d <= TRANSFER_MIN_DIST_M) {
              hasCloseShink = true;
            } else if (proj.d <= TRANSFER_MAX_DIST_M && (!bestShink || proj.d < bestShink.d)) {
              bestShink = { lid, d: proj.d, lat: proj.lat, lng: proj.lng, isShinkansen: true };
            }
          } else if (proj.d > TRANSFER_MIN_DIST_M && proj.d <= TRANSFER_MAX_DIST_M) {
            convProjs.push({ lid, d: proj.d, lat: proj.lat, lng: proj.lng, isShinkansen: false });
          }
        }
        const candidates = convProjs;
        if (!hasCloseShink && bestShink) candidates.push(bestShink);

        for (let li = 0; li < candidates.length; li++) {
          const proj = candidates[li];
          let matched = null;
          for (let ci = 0; ci < clusters.length; ci++) {
            const c = clusters[ci];
            if (Math.hypot((proj.lng - c.lng) * kx, (proj.lat - c.lat) * ky) <= TRANSFER_CLUSTER_M) {
              matched = c;
              break;
            }
          }
          if (matched) {
            matched.sumLat += proj.lat;
            matched.sumLng += proj.lng;
            matched.count += 1;
            matched.lat = matched.sumLat / matched.count;
            matched.lng = matched.sumLng / matched.count;
            if (proj.isShinkansen) matched.isShinkansen = true;
            else matched.hasConventional = true;
          } else {
            clusters.push({
              lat: proj.lat,
              lng: proj.lng,
              sumLat: proj.lat,
              sumLng: proj.lng,
              count: 1,
              isShinkansen: proj.isShinkansen,
              hasConventional: !proj.isShinkansen
            });
          }
        }
        for (let ci = 0; ci < clusters.length; ci++) {
          const c = clusters[ci];
          const isShinkansenOnlyCluster = !!(c.isShinkansen && !c.hasConventional);
          transferConnectorFeatures.push({
            type: "Feature",
            properties: { id: st.id, isMega: isMega, isMajor: isMajor, isShinkansenOnly: isShinkansenOnlyCluster },
            geometry: {
              type: "LineString",
              coordinates: [[st.lng, st.lat], [c.lng, c.lat]]
            }
          });
          transferPlatformFeatures.push({
            type: "Feature",
            id: stId + "-plat-" + ci,
            properties: {
              id: st.id,
              name: st.name,
              pref: st.pref || "",
              isMega: isMega,
              isMajor: isMajor,
              isShinkansen: c.isShinkansen,
              isShinkansenOnly: isShinkansenOnlyCluster
            },
            geometry: {
              type: "Point",
              coordinates: [c.lng, c.lat]
            }
          });
        }
      }
    }

    if (!map.getSource("stations-source")) {
      map.addSource("transfer-connectors-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: transferConnectorFeatures
        }
      });

      map.addSource("transfer-platforms-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: transferPlatformFeatures
        }
      });

      // 0. 乗換駅のホーム連絡線（高ズーム時のみフェードイン表示）
      map.addLayer({
        id: "transfer-connector-casing",
        type: "line",
        source: "transfer-connectors-source",
        minzoom: 12.6,
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": ["case", ["get", "isMega"], "#0f172a", "#334155"],
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 4.6,
            14, 6.4,
            16, 8.0
          ],
          "line-opacity": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 0,
            13.4, 1
          ]
        }
      });

      map.addLayer({
        id: "transfer-connector-fill",
        type: "line",
        source: "transfer-connectors-source",
        minzoom: 12.6,
        layout: {
          "line-cap": "round",
          "line-join": "round"
        },
        paint: {
          "line-color": "#ffffff",
          "line-width": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 2.2,
            14, 3.2,
            16, 4.2
          ],
          "line-opacity": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 0,
            13.4, 1
          ]
        }
      });

      // 0.5 乗換駅のサブホーム丸（離れた路線の上に配置）
      map.addLayer({
        id: "transfer-platform-dots",
        type: "circle",
        source: "transfer-platforms-source",
        minzoom: 12.6,
        paint: {
          "circle-color": "#ffffff",
          "circle-stroke-color": ["case", ["get", "isMega"], "#0f172a", "#334155"],
          "circle-stroke-width": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 1.8,
            14, ["case", ["get", "isMega"], 2.6, ["get", "isMajor"], 2.3, 1.8]
          ],
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            12.6, ["case", ["get", "isMega"], 4.8, ["get", "isMajor"], 4.2, 3.8],
            14, ["case", ["get", "isMega"], 5.6, ["get", "isMajor"], 4.8, 4.4],
            16, ["case", ["get", "isMega"], 6.0, ["get", "isMajor"], 5.2, 4.8]
          ],
          "circle-opacity": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 0,
            13.4, 1
          ],
          "circle-stroke-opacity": [
            "interpolate", ["linear"], ["zoom"],
            12.6, 0,
            13.4, 1
          ]
        }
      });

      map.addSource("stations-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: stationFeatures
        }
      });

      const localTierConfigs = getLocalDotTierConfigs(false);

      // 1. 一般駅の◯ (t4 → t3 → t2 → t1: 空間グリーディ段階表示)
      localTierConfigs.forEach(cfg => {
        map.addLayer({
          id: cfg.dotLayerId,
          type: "circle",
          source: "stations-source",
          minzoom: cfg.minZoom,
          filter: ["all", ["!=", ["get", "isMajor"], true], ["==", ["get", "dotTier"], cfg.dotTier]],
          paint: {
            "circle-color": "#ffffff",
            "circle-stroke-color": "#64748b",
            "circle-stroke-width": [
              "interpolate", ["linear"], ["zoom"],
              7.2, 1.2,
              12, 1.4
            ],
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              7.2, 2.2,
              9.5, 2.7,
              12, 3.6,
              15, 4.8
            ]
          }
        });
      });

      // 2. 主要拠点駅 (Tier2) の◯ (zoom 7.0〜)
      map.addLayer({
        id: "major-tier2-dots",
        type: "circle",
        source: "stations-source",
        minzoom: 7.0,
        filter: ["all", ["==", ["get", "isMajor"], true], ["!=", ["get", "isMega"], true]],
        paint: {
          "circle-color": "#ffffff",
          "circle-stroke-color": "#334155",
          "circle-stroke-width": [
            "interpolate", ["linear"], ["zoom"],
            7.0, 1.4,
            10, 1.8,
            14, 2.5
          ],
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            7.0, 3.0,
            10, 3.8,
            14, 5.2
          ]
        }
      });

      // 3. 最優先メガハブ駅 (Tier1) の◯ (zoom 4.0〜)
      map.addLayer({
        id: "major-mega-dots",
        type: "circle",
        source: "stations-source",
        minzoom: 4.0,
        filter: ["==", ["get", "isMega"], true],
        paint: {
          "circle-color": "#ffffff",
          "circle-stroke-color": "#0f172a",
          "circle-stroke-width": [
            "interpolate", ["linear"], ["zoom"],
            4.0, 1.4,
            10, 2.0,
            14, 2.8
          ],
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            4.0, 3.2,
            10, 4.4,
            14, 6.0
          ]
        }
      });

      // 3.5 距離・運賃マップ用 色分け駅レイヤー (ベース層 + ハイライト層、初期非表示)
      if (!map.getSource("reach-stations-source")) {
        map.addSource("reach-stations-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "reach-stations-base",
          type: "circle",
          source: "reach-stations-source",
          layout: {
            "visibility": "none",
            "circle-sort-key": ["case", ["get", "isMega"], 3, ["get", "isMajor"], 2, ["get", "reachable"], 1, 0]
          },
          paint: {
            "circle-color": "#cbd5e1",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": ["case", ["get", "isMajor"], 1.3, 0.8],
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, ["case", ["get", "isMega"], 3.8, ["get", "isMajor"], 2.8, 2.0],
              8, ["case", ["get", "isMega"], 5.2, ["get", "isMajor"], 4.0, 2.8],
              12, ["case", ["get", "isMega"], 6.6, ["get", "isMajor"], 5.2, 4.2],
              15, ["case", ["get", "isMega"], 7.6, ["get", "isMajor"], 6.0, 5.2]
            ],
            "circle-opacity": 0.14,
            "circle-stroke-opacity": 0.14
          }
        });

        map.addLayer({
          id: "reach-stations-circle",
          type: "circle",
          source: "reach-stations-source",
          layout: {
            "visibility": "none",
            "circle-sort-key": ["case", ["get", "isMega"], 3, ["get", "isMajor"], 2, ["get", "reachable"], 1, 0]
          },
          paint: {
            "circle-color": "#cbd5e1",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": ["case", ["get", "isMajor"], 1.3, 0.8],
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, ["case", ["get", "isMega"], 3.8, ["get", "isMajor"], 2.8, 2.0],
              8, ["case", ["get", "isMega"], 5.2, ["get", "isMajor"], 4.0, 2.8],
              12, ["case", ["get", "isMega"], 6.6, ["get", "isMajor"], 5.2, 4.2],
              15, ["case", ["get", "isMega"], 7.6, ["get", "isMajor"], 6.0, 5.2]
            ],
            "circle-opacity": 0.96,
            "circle-stroke-opacity": 0.92
          }
        });
      }

      // 4. 選択中駅の青塗りつぶし点レイヤー (駅◯直上・駅名ラベル直下)
      if (!map.getSource("selected-station-source")) {
        map.addSource("selected-station-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "selected-station-dot",
          type: "circle",
          source: "selected-station-source",
          paint: {
            "circle-color": "#2563eb",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2.2,
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, 5.5,
              10, 6.5,
              14, 7.5
            ]
          }
        });
      }

      // 4.5 距離・運賃マップのターゲット駅ハイライト & 基準駅ピンレイヤー
      if (!map.getSource("reach-focus-source")) {
        map.addSource("reach-focus-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "reach-focus-ring",
          type: "circle",
          source: "reach-focus-source",
          layout: {
            "visibility": "none"
          },
          paint: {
            "circle-color": "rgba(255, 255, 255, 0.18)",
            "circle-stroke-color": "#0f172a",
            "circle-stroke-width": 2.6,
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, 5.2,
              8, 6.8,
              12, 8.6,
              15, 10.0
            ]
          }
        });
      }

      if (!map.getSource("reach-origin-source")) {
        map.addSource("reach-origin-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "reach-origin-circle",
          type: "circle",
          source: "reach-origin-source",
          layout: {
            "visibility": "none"
          },
          paint: {
            "circle-color": "#1e3a8a",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 3,
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, 6.5,
              10, 8.5,
              14, 10.5
            ]
          }
        });

        if (map.getSource("reach-focus-source")) {
          map.addLayer({
            id: "reach-focus-label",
            type: "symbol",
            source: "reach-focus-source",
            layout: {
              "visibility": "none",
              "text-field": ["get", "label"],
              "text-font": ["Noto Sans Regular"],
              "text-size": [
                "interpolate", ["linear"], ["zoom"],
                5, 10.5,
                9, 12.0,
                13, 13.5
              ],
              "text-anchor": "bottom",
              "text-offset": [0, -0.9],
              "symbol-sort-key": ["get", "sortKey"],
              "text-allow-overlap": false,
              "text-optional": true,
              "text-padding": 3
            },
            paint: {
              "text-color": "#0f172a",
              "text-halo-color": "#ffffff",
              "text-halo-width": 2.6
            }
          });
        }
      }

      // 5. 一般駅の名前ラベル + 同一レイヤー内蔵◯コライダー (t4 → t3 → t2 → t1)
      // 同一 symbol レイヤーに透明 10x10 コライダーを icon-allow-overlap: true で組み込むことで、
      // 自駅のテキストは自己衝突せず、他駅の駅名が自駅の◯へ被るのを防止できる
      localTierConfigs.forEach(cfg => {
        map.addLayer({
          id: cfg.labelLayerId,
          type: "symbol",
          source: "stations-source",
          minzoom: cfg.minZoom,
          filter: ["all", ["!=", ["get", "isMajor"], true], ["==", ["get", "dotTier"], cfg.dotTier]],
          layout: {
            "icon-image": "local-station-collider",
            "icon-anchor": "center",
            "icon-allow-overlap": true,
            "icon-ignore-placement": false,
            "icon-optional": false,
            "icon-padding": 1,
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Regular"],
            "text-size": [
              "interpolate", ["linear"], ["zoom"],
              7.2, 11.0,
              10.4, 11.4,
              14, 12.5,
              16, 13.5
            ],
            "text-anchor": "left",
            "text-offset": ["literal", [0.85, 0]],
            "text-justify": "left",
            "symbol-sort-key": ["-", 1000000, ["get", "score"]],
            "text-allow-overlap": false,
            "text-ignore-placement": false,
            "text-optional": true,
            "text-padding": cfg.textPadding
          },
          paint: {
            "text-color": "#1e293b",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2.5,
            "text-halo-blur": 0.5,
            "text-opacity": 1.0
          }
        });
      });

      // 6. 主要拠点駅◯の衝突コライダー (zoom 7.0〜)
      map.addLayer({
        id: "major-tier2-dot-colliders",
        type: "symbol",
        source: "stations-source",
        minzoom: 7.0,
        filter: ["all", ["==", ["get", "isMajor"], true], ["!=", ["get", "isMega"], true]],
        layout: {
          "icon-image": "station-collider",
          "icon-allow-overlap": true,
          "icon-ignore-placement": false,
          "icon-padding": 6
        }
      });

      // 8. メガハブ駅◯の衝突コライダー (zoom 4.0〜)
      map.addLayer({
        id: "major-mega-dot-colliders",
        type: "symbol",
        source: "stations-source",
        minzoom: 4.0,
        filter: ["==", ["get", "isMega"], true],
        layout: {
          "icon-image": "station-collider",
          "icon-allow-overlap": true,
          "icon-ignore-placement": false,
          "icon-padding": 6
        }
      });

      // 9. 主要拠点駅 (Tier2) の名前ラベル (zoom 7.0〜)
      map.addLayer({
        id: "major-tier2-labels",
        type: "symbol",
        source: "stations-source",
        minzoom: 7.0,
        filter: ["all", ["==", ["get", "isMajor"], true], ["!=", ["get", "isMega"], true]],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": [
            "interpolate", ["linear"], ["zoom"],
            7.0, 11.5,
            11, 13.0,
            15, 14.5
          ],
          "text-anchor": "left",
          "text-offset": ["literal", [0.7, 0]],
          "text-justify": "left",
          "symbol-sort-key": ["-", 1000000, ["get", "score"]],
          "text-allow-overlap": false,
          "text-ignore-placement": false,
          "text-optional": true,
          "text-padding": 8
        },
        paint: {
          "text-color": "#0f172a",
          "text-halo-color": "#ffffff",
          "text-halo-width": 2.5,
          "text-halo-blur": 0.5,
          "text-opacity": 1.0
        }
      });

      // 9. 最優先メガハブ駅 (Tier1) の名前ラベル (zoom 4.0〜)
      map.addLayer({
        id: "major-mega-labels",
        type: "symbol",
        source: "stations-source",
        minzoom: 4.0,
        filter: ["==", ["get", "isMega"], true],
        layout: {
          "text-field": ["get", "name"],
          "text-font": ["Noto Sans Regular"],
          "text-size": [
            "interpolate", ["linear"], ["zoom"],
            4.0, 12.0,
            9, 13.5,
            14, 15.5
          ],
          "text-anchor": "left",
          "text-offset": ["literal", [0.65, 0]],
          "text-justify": "left",
          "symbol-sort-key": ["-", 1000000, ["get", "score"]],
          "text-allow-overlap": false,
          "text-ignore-placement": false,
          "text-optional": true,
          "text-padding": 8
        },
        paint: {
          "text-color": "#0f172a",
          "text-halo-color": "#ffffff",
          "text-halo-width": 2.5,
          "text-halo-blur": 0.5
        }
      });
    } else {
      map.getSource("stations-source").setData({
        type: "FeatureCollection",
        features: stationFeatures
      });
      if (map.getSource("transfer-connectors-source")) {
        map.getSource("transfer-connectors-source").setData({
          type: "FeatureCollection",
          features: transferConnectorFeatures
        });
      }
      if (map.getSource("transfer-platforms-source")) {
        map.getSource("transfer-platforms-source").setData({
          type: "FeatureCollection",
          features: transferPlatformFeatures
        });
      }
    }

    // --- D. 経路探索ハイライトレイヤーの準備 ---
    if (!map.getSource("route-source")) {
      map.addSource("route-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: []
        }
      });

      // 駅名ラベルより下層にハイライト線を配置し、駅名が線の下に隠れるのを防ぐ
      const labelBeforeId = LOCAL_LABEL_LAYER_IDS.find(id => map.getLayer(id)) || (map.getLayer("major-tier2-labels") ? "major-tier2-labels" : undefined);

      // --- 最安きっぷ サブ切符ハイライトレイヤー (アクティブ切符の下層・切符カラー対応) ---
      map.addLayer({
        id: "route-sub-glow",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "sub-ticket"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "ticketColor"], "#059669"],
          "line-width": 12,
          "line-blur": 4,
          "line-opacity": 0.45
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-sub-core",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "sub-ticket"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "ticketColor"], "#059669"],
          "line-width": 5.5,
          "line-opacity": 0.72
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-glow",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "conventional"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "ticketColor"], "#00ffff"],
          "line-width": 16,
          "line-blur": 6,
          "line-opacity": 0.7
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-core",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "conventional"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": ["coalesce", ["get", "ticketColor"], "#0284c7"],
          "line-width": 8,
          "line-opacity": 1.0
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-shine",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "conventional"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#e0f2fe",
          "line-width": 2.5,
          "line-opacity": 0.95
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-shinkansen-glow",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "shinkansen"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#3b82f6",
          "line-width": 16,
          "line-blur": 6,
          "line-opacity": 0.75
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-shinkansen-core",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "shinkansen"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#003399",
          "line-width": 9,
          "line-opacity": 1.0
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-shinkansen-stripe",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "shinkansen"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": 3,
          "line-dasharray": [3, 2],
          "line-opacity": 0.95
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-duplicate-glow",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "duplicate"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#ef4444",
          "line-width": 18,
          "line-blur": 6,
          "line-opacity": 0.8
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-duplicate-core",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "duplicate"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": "#dc2626",
          "line-width": 9,
          "line-opacity": 1.0
        }
      }, labelBeforeId);

      map.addLayer({
        id: "route-duplicate-stripe",
        type: "line",
        source: "route-source",
        filter: ["==", ["get", "routeType"], "duplicate"],
        layout: { "line-cap": "butt", "line-join": "round" },
        paint: {
          "line-color": "#ffffff",
          "line-width": 3,
          "line-dasharray": [2, 2],
          "line-opacity": 0.95
        }
      }, labelBeforeId);

      // --- D-2. 選択路線区間専用ハイライトレイヤーの準備 ---
      if (!map.getSource("route-section-focus-source")) {
        map.addSource("route-section-focus-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        map.addLayer({
          id: "route-section-focus-glow",
          type: "line",
          source: "route-section-focus-source",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#fb923c",
            "line-width": 20,
            "line-blur": 6,
            "line-opacity": 0.75
          }
        }, labelBeforeId);

        map.addLayer({
          id: "route-section-focus-casing",
          type: "line",
          source: "route-section-focus-source",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#ffffff",
            "line-width": 13,
            "line-opacity": 0.95
          }
        }, labelBeforeId);

        map.addLayer({
          id: "route-section-focus-core",
          type: "line",
          source: "route-section-focus-source",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#ea580c",
            "line-width": 8,
            "line-opacity": 1.0
          }
        }, labelBeforeId);

        map.addLayer({
          id: "route-section-focus-shine",
          type: "line",
          source: "route-section-focus-source",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#ffedd5",
            "line-width": 2.5,
            "line-opacity": 0.9
          }
        }, labelBeforeId);
      }

      // --- D-2. 通過路線強調表示の始点・終点駅 (WebGL ネイティブ GeoJSON レイヤー) ---
      if (!map.getSource("route-section-endpoints-source")) {
        map.addSource("route-section-endpoints-source", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: []
          }
        });

        // 始終点駅の◯ (オレンジ塗り＋白縁取り、既存駅◯と完全同心円)
        map.addLayer({
          id: "route-section-endpoints-dot",
          type: "circle",
          source: "route-section-endpoints-source",
          paint: {
            "circle-color": "#ea580c",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2.5,
            "circle-radius": [
              "interpolate", ["linear"], ["zoom"],
              4, 5.5,
              10, 7.0,
              14, 8.5
            ],
            "circle-translate": [0, 0]
          }
        });

        // 始終点駅のラベル (白縁取り付き、◯の中心に影響を与えず真上に配置)
        map.addLayer({
          id: "route-section-endpoints-label",
          type: "symbol",
          source: "route-section-endpoints-source",
          layout: {
            "text-field": ["get", "name"],
            "text-font": ["Noto Sans Regular"],
            "text-size": [
              "interpolate", ["linear"], ["zoom"],
              6, 11.5,
              10, 13.0,
              14, 15.0
            ],
            "text-offset": [0, -1.3],
            "text-anchor": "bottom",
            "text-allow-overlap": true,
            "text-ignore-placement": true
          },
          paint: {
            "text-color": "#9a3412",
            "text-halo-color": "#ffffff",
            "text-halo-width": 2.5
          }
        });
      }
    }

    // --- E. 発・経由・着ピン WebGL レイヤーの準備 ---
    if (!map.getSource("route-pins-source")) {
      map.addSource("route-pins-source", {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: []
        }
      });

      map.addLayer({
        id: "route-pins-circle",
        type: "circle",
        source: "route-pins-source",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": ["get", "radius"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5
        }
      });

      map.addLayer({
        id: "route-pins-label",
        type: "symbol",
        source: "route-pins-source",
        layout: {
          "text-field": ["get", "label"],
          "text-font": ["Noto Sans Regular"],
          "text-size": 12,
          "text-anchor": "center",
          "text-allow-overlap": true,
          "text-ignore-placement": true,
          "icon-allow-overlap": true
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#ffffff",
          "text-halo-width": 0.5
        }
      });

      ['route-pins-circle', 'route-pins-label'].forEach(layerId => {
        map.on('mouseenter', layerId, (e) => {
          map.getCanvas().style.cursor = 'pointer';
          if (e.features && e.features.length > 0) {
            const f = e.features[0];
            const coords = f.geometry.coordinates.slice();
            const overlayTip = getZoneOverlayTooltipAtPoint(e.point);
            const title = (f.properties && f.properties.title) || '';
            const tip = overlayTip || title;
            if (tip && hoverPopup) {
              hoverPopup.setLngLat(coords).setHTML(`<div class="station-hover-tooltip">${tip}</div>`).addTo(map);
            }
          }
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
          if (hoverPopup) hoverPopup.remove();
        });
      });
    }

    applyShinkansenVisibility();
  }

  // =======================================================
  // ヘルパー: 画面幅に応じた路線名ラベル透過度
  // =======================================================
  function getLineLabelsOpacityExpression() {
    const isMobile = window.innerWidth <= 768;
    return [
      "interpolate", ["linear"], ["zoom"],
      isMobile ? 5.2 : 6.5, 0,
      isMobile ? 5.8 : 7.2, 0.88
    ];
  }

  // =======================================================
  // ヘルパー: レイヤーのレスポンシブ minzoom & プロパティ制御
  // =======================================================
  function getLocalDotTierConfigs(isMobile) {
    // 背面 → 前面の描画・衝突順 (t4 → t3 → t2 → t1)
    const specs = [
      { dotTier: 4, pcMin: 10.4, mobMin: 9.0, textPadding: 6 },
      { dotTier: 3, pcMin: 9.5,  mobMin: 8.2, textPadding: 8 },
      { dotTier: 2, pcMin: 8.4,  mobMin: 7.2, textPadding: 9 },
      { dotTier: 1, pcMin: 7.2,  mobMin: 6.0, textPadding: 11 }
    ];
    return specs.map(s => {
      const minZoom = isMobile ? s.mobMin : s.pcMin;
      return {
        dotTier: s.dotTier,
        minZoom,
        fadeEnd: Number((minZoom + 0.25).toFixed(2)),
        textPadding: s.textPadding,
        dotLayerId: `local-station-dots-t${s.dotTier}`,
        labelLayerId: `local-station-labels-t${s.dotTier}`
      };
    });
  }

  let currentZoomIsMobile = null;
  function updateResponsiveLayerZooms(force = false) {
    if (!map) return;
    const isMobile = window.innerWidth <= 768;
    if (!force && currentZoomIsMobile === isMobile) return;
    currentZoomIsMobile = isMobile;

    // 1. 最優先メガハブ駅 (Tier1)
    const megaMin = isMobile ? 3.5 : 4.0;
    ['major-mega-dots', 'major-mega-dot-colliders', 'major-mega-labels'].forEach(id => {
      if (map.getLayer(id)) map.setLayerZoomRange(id, megaMin, 24);
    });
    if (map.getLayer('major-mega-dots')) {
      map.setPaintProperty('major-mega-dots', 'circle-radius', [
        'interpolate', ['linear'], ['zoom'],
        megaMin, isMobile ? 3.0 : 3.2,
        10, 4.4,
        14, 6.0
      ]);
    }
    if (map.getLayer('major-mega-labels')) {
      map.setLayoutProperty('major-mega-labels', 'text-size', [
        'interpolate', ['linear'], ['zoom'],
        megaMin, 12.0,
        9, 13.5,
        14, 15.5
      ]);
    }

    // 2. 路線名ラベル
    const lineMin = isMobile ? 5.2 : 6.5;
    if (map.getLayer('line-labels')) {
      map.setLayerZoomRange('line-labels', lineMin, 24);
      map.setLayoutProperty('line-labels', 'text-size', [
        'interpolate', ['linear'], ['zoom'],
        lineMin, 11.5,
        12, 12.5,
        15, 13.5
      ]);
      if (!STATE.selectedLineId && !ROUTE_STATE.lastResult) {
        map.setPaintProperty('line-labels', 'text-opacity', getLineLabelsOpacityExpression());
      }
    }

    // 3. 主要拠点駅 (Tier2)
    const tier2Min = isMobile ? 5.5 : 7.0;
    ['major-tier2-dots', 'major-tier2-dot-colliders', 'major-tier2-labels'].forEach(id => {
      if (map.getLayer(id)) map.setLayerZoomRange(id, tier2Min, 24);
    });
    if (map.getLayer('major-tier2-dots')) {
      map.setPaintProperty('major-tier2-dots', 'circle-radius', [
        'interpolate', ['linear'], ['zoom'],
        tier2Min, isMobile ? 2.8 : 3.0,
        10, 3.8,
        14, 5.2
      ]);
    }
    if (map.getLayer('major-tier2-labels')) {
      map.setLayoutProperty('major-tier2-labels', 'text-size', [
        'interpolate', ['linear'], ['zoom'],
        tier2Min, 11.5,
        11, 13.0,
        15, 14.5
      ]);
      map.setPaintProperty('major-tier2-labels', 'text-opacity', 1.0);
    }

    // 4. 一般駅の◯・駅名ラベル・コライダー (t1〜t4)
    const baseZoom = isMobile ? 6.0 : 7.2;
    const midZoom = isMobile ? 8.2 : 9.5;
    const fullZoom = isMobile ? 9.0 : 10.4;
    getLocalDotTierConfigs(isMobile).forEach(cfg => {
      [cfg.dotLayerId, cfg.labelLayerId].forEach(id => {
        if (map.getLayer(id)) map.setLayerZoomRange(id, cfg.minZoom, 24);
      });
      if (map.getLayer(cfg.dotLayerId)) {
        map.setPaintProperty(cfg.dotLayerId, 'circle-radius', [
          'interpolate', ['linear'], ['zoom'],
          baseZoom, isMobile ? 2.0 : 2.2,
          midZoom, isMobile ? 2.5 : 2.7,
          12, 3.6,
          15, 4.8
        ]);
        map.setPaintProperty(cfg.dotLayerId, 'circle-stroke-width', [
          'interpolate', ['linear'], ['zoom'],
          baseZoom, 1.2,
          12, 1.4
        ]);
      }
      if (map.getLayer(cfg.labelLayerId)) {
        map.setLayoutProperty(cfg.labelLayerId, 'text-size', [
          'interpolate', ['linear'], ['zoom'],
          baseZoom, 11.0,
          fullZoom, 11.4,
          14, 12.5,
          16, 13.5
        ]);
        map.setPaintProperty(cfg.labelLayerId, 'text-opacity', 1.0);
      }
    });
  }

  // =======================================================
  // ヘルパー: 選択中駅のハイライト (青塗りつぶし点 & 駅名青強調)
  // =======================================================
  function updateSelectedStationHighlight(stId, st) {
    if (!map) return;
    // 1. 青塗りつぶし点
    const selSource = map.getSource('selected-station-source');
    if (selSource) {
      selSource.setData({
        type: 'FeatureCollection',
        features: (st && stId) ? [{
          type: 'Feature',
          properties: { id: stId },
          geometry: {
            type: 'Point',
            coordinates: [st.lng, st.lat]
          }
        }] : []
      });
    }

    // 2. 駅名ラベルの文字色強調
    STATION_LABEL_LAYERS.forEach(layerId => {
      if (!map.getLayer(layerId)) return;
      const isMajorLayer = (layerId === 'major-mega-labels' || layerId === 'major-tier2-labels');
      const defColor = isMajorLayer ? '#0f172a' : '#1e293b';
      if (stId) {
        map.setPaintProperty(layerId, 'text-color', [
          'case',
          ['==', ['get', 'id'], stId], '#1d4ed8',
          defColor
        ]);
      } else {
        map.setPaintProperty(layerId, 'text-color', defColor);
      }
    });
  }

  // =======================================================
  // ヘルパー: 画面幅に応じた検索プレースホルダー切り替え
  // =======================================================
  function updateSearchPlaceholder() {
    const searchInput = document.getElementById('station-search');
    if (!searchInput) return;
    if (window.innerWidth <= 768) {
      searchInput.placeholder = '駅名を検索';
    } else {
      searchInput.placeholder = '駅名を検索 (例: 新宿, tokyo)';
    }
  }

  // =======================================================
  // ヘルパー: パネル・ヘッダーを考慮した可視領域パディング計算
  // =======================================================
  function getVisibleMapPadding(basePad = 60) {
    if (!map) return { top: basePad, bottom: basePad, left: basePad, right: basePad };
    const mapContainer = map.getContainer();
    if (!mapContainer) return { top: basePad, bottom: basePad, left: basePad, right: basePad };

    const mapRect = mapContainer.getBoundingClientRect();
    const mapW = mapRect.width || window.innerWidth || 800;
    const mapH = mapRect.height || window.innerHeight || 600;

    let left = basePad;
    let top = basePad;
    let right = Math.max(basePad, 72);
    let bottom = basePad;

    const isMobile = window.innerWidth <= 768;
    const routePanel = document.getElementById('route-panel');
    let isMobileResultSheet = false;

    // #route-panel の計測
    if (routePanel) {
      const pStyle = window.getComputedStyle(routePanel);
      if (pStyle.display !== 'none' && pStyle.visibility !== 'hidden') {
        const panelRect = routePanel.getBoundingClientRect();
        if (!isMobile && panelRect.width > 0 && panelRect.width < mapW * 0.7) {
          // PC / タブレット (左側配置)
          left = Math.round(panelRect.right - mapRect.left) + 36;
        } else if (isMobile && routePanel.classList.contains('has-result') && !routePanel.classList.contains('is-editing') && !routePanel.classList.contains('is-suspended')) {
          // スマホ (下部ボトムシート: translateY で下に下がった分を正しく反映)
          isMobileResultSheet = true;
          const visibleBottomHeight = Math.max(0, Math.round(mapRect.bottom - panelRect.top));
          bottom = visibleBottomHeight + 20;
        }
      }
    }

    // 上部 .map-header の計測
    const mapHeader = document.querySelector('.map-header');
    if (mapHeader) {
      const hStyle = window.getComputedStyle(mapHeader);
      if (hStyle.display !== 'none' && hStyle.visibility !== 'hidden') {
        const headerRect = mapHeader.getBoundingClientRect();
        if (headerRect.height > 0) {
          top = Math.max(top, Math.round(headerRect.bottom - mapRect.top) + 24);
        }
      }
    }

    // 上限クランプ（エラー防止）: スマホ結果モード時は bottom が mapH * 0.62 まで許容
    const maxHorizPad = Math.floor(mapW * 0.35);
    const maxBottomPad = Math.floor(mapH * (isMobileResultSheet ? 0.62 : 0.35));
    const maxTopPad = Math.floor(mapH * (isMobileResultSheet ? 0.25 : 0.35));

    if (left + right >= mapW * 0.75) {
      left = Math.min(left, maxHorizPad);
      right = Math.min(right, maxHorizPad);
    }
    if (top + bottom >= mapH * (isMobileResultSheet ? 0.85 : 0.75)) {
      top = Math.min(top, maxTopPad);
      bottom = Math.min(bottom, maxBottomPad);
    }

    return { top, bottom, left, right };
  }

  // =======================================================
  // ヘルパー: 駅フォーカス時の可視領域オフセット計算 ([0, offsetY])
  // =======================================================
  function getStationCenterOffset() {
    if (!map) return [0, 0];
    const mapContainer = map.getContainer();
    if (!mapContainer) return [0, 0];

    const mapRect = mapContainer.getBoundingClientRect();
    if (window.innerWidth > 768) {
      return [0, 0];
    }

    let visibleTop = 0;
    const header = document.querySelector('.map-header');
    if (header) {
      const hStyle = window.getComputedStyle(header);
      if (hStyle.display !== 'none' && hStyle.visibility !== 'hidden') {
        const headerRect = header.getBoundingClientRect();
        visibleTop = Math.max(0, Math.round(headerRect.bottom - mapRect.top) + 8);
      }
    }

    let visibleBottom = mapRect.height;
    const sheet = document.getElementById('station-sheet');
    if (sheet) {
      const sStyle = window.getComputedStyle(sheet);
      if (sStyle.display !== 'none' && sStyle.visibility !== 'hidden') {
        const sheetRect = sheet.getBoundingClientRect();
        if (sheetRect.top < mapRect.bottom) {
          visibleBottom = Math.round(sheetRect.top - mapRect.top) - 8;
        }
      }
    }

    if (visibleBottom <= visibleTop + 40) {
      visibleBottom = Math.max(visibleTop + 40, Math.round(mapRect.height * 0.45));
    }

    const targetY = (visibleTop + visibleBottom) / 2;
    const mapCenterY = mapRect.height / 2;
    let offsetY = Math.round(targetY - mapCenterY);

    const maxAbsOffset = Math.round(mapRect.height * 0.42);
    offsetY = Math.max(-maxAbsOffset, Math.min(maxAbsOffset, offsetY));

    return [0, offsetY];
  }

  // 互換性スタブ
  function updateStationMarkerSizes() {}
  function updateLabelsVisibility() {}
  function updateLineLabelsVisibility() {}
  function updateLineWeights() {}
  function setupLineLabels() {}
  function getZoomLayout() { return { placedLineSlots: [] }; }
  // =======================================================
  // 5.0 全路線の向きを「公式起点 (0.0km) → 終点」へ正規化
  // =======================================================
  function normalizeLineStationOrders() {
    const kilos = (typeof window !== 'undefined') ? window.JR_OFFICIAL_KILOS : null;
    if (!kilos || !LINES) return [];

    const reversedList = [];

    function getChainDirection(stIds, line) {
      const lineKilos = (kilos[line.id] || kilos[line.name] || (line.marsCode ? kilos[line.marsCode] : null)) || line.stationKilos;
      if (!lineKilos) return 1;

      let firstK = null, lastK = null;
      for (let i = 0; i < stIds.length; i++) {
        const id = stIds[i];
        const name = STATIONS[id] ? STATIONS[id].name : id;
        const k = (lineKilos[id] !== undefined) ? lineKilos[id] : lineKilos[name];
        if (k !== undefined) { firstK = k; break; }
      }
      for (let i = stIds.length - 1; i >= 0; i--) {
        const id = stIds[i];
        const name = STATIONS[id] ? STATIONS[id].name : id;
        const k = (lineKilos[id] !== undefined) ? lineKilos[id] : lineKilos[name];
        if (k !== undefined) { lastK = k; break; }
      }
      if (firstK !== null && lastK !== null && firstK > lastK) return -1;
      return 1;
    }

    LINES.forEach(line => {
      if (line._isNormalized) return;
      line._isNormalized = true;

      if (line.stations && getChainDirection(line.stations, line) === -1) {
        reversedList.push({ id: line.id, name: line.name });
        line.stations.reverse();
      }

      if (line.branches) {
        line.branches.forEach((b) => {
          if (getChainDirection(b, line) === -1) {
            b.reverse();
          }
        });
      }
    });

    return reversedList;
  }

  // =======================================================
  // 5. インデックス作成 (隣接駅の計算)
  // =======================================================
  const adjacentIndex = new Map();

  function buildAdjacentStationsIndex() {
    normalizeLineStationOrders();

    adjacentIndex.clear();
    LINES.forEach(line => {
      const chains = [line.stations, ...(line.branches || [])];
      chains.forEach(stIds => {
        if (!stIds || stIds.length === 0) return;
        for (let i = 0; i < stIds.length; i++) {
          const cur = stIds[i];
          if (!adjacentIndex.has(cur)) {
            adjacentIndex.set(cur, {});
          }
          const adj = adjacentIndex.get(cur);

          let prev = null;
          if (i > 0) {
            prev = stIds[i - 1];
          } else if (line.isLoop && stIds.length > 2) {
            prev = (stIds[stIds.length - 1] === stIds[0]) ? stIds[stIds.length - 2] : stIds[stIds.length - 1];
          }

          let next = null;
          if (i < stIds.length - 1) {
            next = stIds[i + 1];
          } else if (line.isLoop && stIds.length > 2) {
            next = (stIds[stIds.length - 1] === stIds[0]) ? stIds[1] : stIds[0];
          }

          if (!adj[line.id]) {
            adj[line.id] = {
              prev: prev ? [prev] : [],
              next: next ? [next] : []
            };
          } else {
            if (prev && !adj[line.id].prev.includes(prev)) {
              adj[line.id].prev.push(prev);
            }
            if (next && !adj[line.id].next.includes(next)) {
              adj[line.id].next.push(next);
            }
          }
        }
      });
    });

    // 環状線 (山手線) の品川・田端端点の両方向接続補正
    if (adjacentIndex.has('shinagawa') && adjacentIndex.get('shinagawa')['yamanote']) {
      const adj = adjacentIndex.get('shinagawa')['yamanote'];
      if (!adj.prev.includes('takanawa-gateway')) adj.prev.unshift('takanawa-gateway');
    }
    if (adjacentIndex.has('tabata') && adjacentIndex.get('tabata')['yamanote']) {
      const adj = adjacentIndex.get('tabata')['yamanote'];
      if (!adj.next.includes('nishi-nippori')) adj.next.push('nishi-nippori');
    }
  }

  // 経路ハイライト中か判定
  function isRouteHighlighted() {
    return !!(ROUTE_STATE.lastResult || ROUTE_STATE.cheapestPlanResult);
  }

  // 経路表示時の背景路線・駅スタイルの適用
  function applyRouteBackgroundStyle() {
    if (!map) return;
    const isDim = (ROUTE_STATE.dimBackground !== false);
    const lineOpacity = isDim ? 0.12 : 0.95;
    const shinkansenOpacity = isDim ? 0.12 : 1.0;
    const labelsOpacity = isDim ? 0.25 : getLineLabelsOpacityExpression();
    const stationVisibility = isDim ? 'none' : 'visible';

    try {
      if (map.getLayer('conventional-lines')) {
        map.setPaintProperty('conventional-lines', 'line-opacity', lineOpacity);
      }
      if (map.getLayer('shinkansen-lines-casing')) {
        map.setPaintProperty('shinkansen-lines-casing', 'line-opacity', shinkansenOpacity);
      }
      if (map.getLayer('shinkansen-lines-dash')) {
        map.setPaintProperty('shinkansen-lines-dash', 'line-opacity', shinkansenOpacity);
      }
      if (map.getLayer('line-labels')) {
        map.setPaintProperty('line-labels', 'text-opacity', labelsOpacity);
      }
      [...TRANSFER_CONNECTOR_LAYERS, ...STATION_DOT_LAYERS].forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', stationVisibility);
      });
      STATION_COLLIDER_LAYERS.forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', stationVisibility);
      });
      LOCAL_LABEL_LAYER_IDS.forEach(id => {
        if (map.getLayer(id)) {
          map.setLayoutProperty(id, 'icon-ignore-placement', isDim);
        }
      });
    } catch (e) {}

    updateRouteBgButtonUI();
  }

  function updateRouteBgButtonUI() {
    const btn = document.getElementById('btn-toggle-route-bg');
    if (!btn) return;
    if (isRouteHighlighted()) {
      btn.style.display = 'inline-flex';
      const isDim = (ROUTE_STATE.dimBackground !== false);
      const svgEyeOff = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
      const svgEye = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
      if (isDim) {
        btn.innerHTML = svgEyeOff;
        btn.classList.add('active');
        btn.title = '他路線・駅表示';
        btn.setAttribute('aria-label', '他路線・駅表示');
      } else {
        btn.innerHTML = svgEye;
        btn.classList.remove('active');
        btn.title = '他路線・駅淡色表示';
        btn.setAttribute('aria-label', '他路線・駅淡色表示');
      }
    } else {
      btn.style.display = 'none';
    }
  }

  // =======================================================
  // 6. 路線ハイライト選択
  // =======================================================
  function selectLine(lineId) {
    STATE.selectedLineId = lineId;

    const banner = document.getElementById('line-banner');

    if (!lineId) {
      if (banner) banner.style.display = 'none';
      if (isRouteHighlighted()) {
        applyRouteBackgroundStyle();
        return;
      }
      if (isReachMapActive()) {
        applyReachBackgroundStyle();
        return;
      }
      if (map) {
        if (map.getLayer('conventional-lines')) {
          map.setPaintProperty('conventional-lines', 'line-opacity', 1.0);
        }
        if (map.getLayer('shinkansen-lines-casing')) {
          map.setPaintProperty('shinkansen-lines-casing', 'line-opacity', 1.0);
        }
        if (map.getLayer('shinkansen-lines-dash')) {
          map.setPaintProperty('shinkansen-lines-dash', 'line-opacity', 1.0);
        }
        if (map.getLayer('line-labels')) {
          map.setPaintProperty('line-labels', 'text-opacity', getLineLabelsOpacityExpression());
        }
      }
      return;
    }

    const line = LINES.find(l => l.id === lineId);
    if (!line) return;

    if (banner) {
      const badge = document.getElementById('banner-badge');
      if (badge) {
        badge.textContent = line.code || 'JR';
        badge.style.background = line.color;
        badge.style.color = line.textColor || '#fff';
      }
      const bannerName = document.getElementById('banner-name');
      if (bannerName) bannerName.textContent = line.name;
      const bannerEn = document.getElementById('banner-en');
      if (bannerEn) bannerEn.textContent = line.en || '';
      const desc = line.description ? `${line.description} ` : '';
      const totalCount = new Set([...line.stations, ...(line.branches ? line.branches.flat() : [])]).size;
      const bannerDesc = document.getElementById('banner-desc');
      if (bannerDesc) bannerDesc.textContent = `${desc}(全${totalCount}駅)`;
      banner.style.display = 'flex';
    }

    if (map) {
      if (map.getLayer('conventional-lines')) {
        map.setPaintProperty('conventional-lines', 'line-opacity', [
          'case',
          ['==', ['get', 'lineId'], lineId], 1.0,
          0.2
        ]);
      }
      if (map.getLayer('shinkansen-lines-casing')) {
        map.setPaintProperty('shinkansen-lines-casing', 'line-opacity', [
          'case',
          ['==', ['get', 'lineId'], lineId], 1.0,
          0.2
        ]);
      }
      if (map.getLayer('shinkansen-lines-dash')) {
        map.setPaintProperty('shinkansen-lines-dash', 'line-opacity', [
          'case',
          ['==', ['get', 'lineId'], lineId], 1.0,
          0.2
        ]);
      }
      if (map.getLayer('line-labels')) {
        map.setPaintProperty('line-labels', 'text-opacity', [
          'case',
          ['==', ['get', 'lineId'], lineId], 1.0,
          0.2
        ]);
      }

      const coords = lineCoordinatesMap.get(lineId);
      if (coords && coords.length > 0) {
        let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
        coords.forEach(pt => {
          const lng = pt[0], lat = pt[1];
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        });
        if (minLng !== Infinity) {
          map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
            padding: 60,
            maxZoom: 14,
            duration: 700
          });
        }
      }
    }
  }

  function closeLineBanner() {
    if (!STATE.selectedLineId) {
      const banner = document.getElementById('line-banner');
      if (banner) banner.style.display = 'none';
      return;
    }
    selectLine(null);
  }

  // JR各社コーポレートカラー
  const JR_COMPANY_COLORS = {
    east: '#008c44',      // JR東日本 (緑)
    central: '#f97316',   // JR東海 (オレンジ)
    west: '#0072bc',      // JR西日本 (青)
    hokkaido: '#84cc16',  // JR北海道 (萌黄/ライトグリーン)
    shikoku: '#0ea5e9',   // JR四国 (水色)
    kyushu: '#dc2626'     // JR九州 (赤)
  };

  // 会社境界駅オーバーライド (駅名標の管轄会社カラー優先)
  const STATION_COMPANY_OVERRIDE = {
    'tokyo': 'east',
    'shinagawa': 'east',
    'ueno': 'east',
    'shinjuku': 'east',
    'nagoya': 'central',
    'maibara': 'west',
    'kyoto': 'west',
    'osaka': 'west',
    'st-fzkz': 'west',
    'shin-osaka': 'west',
    'shin-kobe': 'west',
    'shinkobe': 'west',
    'hiroshima': 'west',
    'atami': 'east',
    'st-e3g7': 'west',
    'kokura': 'kyushu',
    'hakata': 'kyushu',
    'shin-aomori': 'east',
    'sapporo': 'hokkaido',
    'takamatsu': 'shikoku',
    'st-qwme': 'shikoku'
  };

  // 都道府県別所轄JR会社マップ
  const PREF_COMPANY_MAP = {
    '北海道': 'hokkaido',
    '青森県': 'east', '岩手県': 'east', '宮城県': 'east', '秋田県': 'east', '山形県': 'east', '福島県': 'east',
    '茨城県': 'east', '栃木県': 'east', '群馬県': 'east', '埼玉県': 'east', '千葉県': 'east', '東京都': 'east', '神奈川県': 'east',
    '新潟県': 'east', '山梨県': 'east', '長野県': 'east',
    '静岡県': 'central', '愛知県': 'central', '岐阜県': 'central', '三重県': 'central',
    '富山県': 'west', '石川県': 'west', '福井県': 'west', '滋賀県': 'west', '京都府': 'west', '大阪府': 'west',
    '兵庫県': 'west', '奈良県': 'west', '和歌山県': 'west', '鳥取県': 'west', '島根県': 'west', '岡山県': 'west',
    '広島県': 'west', '山口県': 'west',
    '徳島県': 'shikoku', '香川県': 'shikoku', '愛媛県': 'shikoku', '高知県': 'shikoku',
    '福岡県': 'kyushu', '佐賀県': 'kyushu', '長崎県': 'kyushu', '熊本県': 'kyushu', '大分県': 'kyushu', '宮崎県': 'kyushu', '鹿児島県': 'kyushu', '沖縄県': 'kyushu'
  };

  function getStationCompanyKey(st) {
    if (!st) return 'east';
    if (STATION_COMPANY_OVERRIDE[st.id]) {
      return STATION_COMPANY_OVERRIDE[st.id];
    }
    if (st.pref && PREF_COMPANY_MAP[st.pref]) {
      return PREF_COMPANY_MAP[st.pref];
    }
    // 路線からフォールバック
    if (st.lines && st.lines.length > 0 && window.JR_FARE_ENGINE && window.JR_FARE_ENGINE.getLineCompany) {
      for (const lId of st.lines) {
        if (lId === 'hakataminami-line') continue; // 西日本だが福岡
        const comp = window.JR_FARE_ENGINE.getLineCompany(lId, st.name, st.name);
        if (comp) return comp;
      }
    }
    return 'east';
  }

  /**
   * マルス券面地紋の発売会社キーを境界駅・利用経路別に厳密判定
   */
  function getTicketIssuingCompanyKey(result, deptSt) {
    const baseCompany = getStationCompanyKey(deptSt);
    if (!result) return baseCompany;

    const fr = result.fareRules || {};
    const sections = Array.isArray(result.sections) ? result.sections : [];
    const firstSec = sections[0] || null;
    const deptName = (deptSt && deptSt.name) || result.deptName || '';

    // 境界駅での新幹線単独・管理外事業者路線発着時の発売会社切替
    const tokaidoShinkansenBorders = new Set(['東京', '品川', '新横浜', '小田原', '熱海', '米原', '京都', '新大阪']);
    if (tokaidoShinkansenBorders.has(deptName)) {
      if (fr.primaryCompany === 'central' && !fr.isInterCompany) return 'central';
      if (firstSec && firstSec.lineId === 'shinkansen-tokaido') {
        if ((baseCompany === 'east' && (fr.eastKm || 0) === 0) ||
            (baseCompany === 'west' && (fr.westKm || 0) === 0)) {
          return 'central';
        }
      }
      if (deptName === '熱海' && firstSec && firstSec.lineId === 'tokai-tokaido' && (fr.eastKm || 0) === 0) {
        return 'central';
      }
    }

    if (deptName === '小倉' || deptName === '博多') {
      if (fr.primaryCompany === 'west' && !fr.isInterCompany) return 'west';
      if (firstSec && (firstSec.lineId === 'shinkansen-sanyo' || firstSec.lineId === 'hakataminami-line') && (fr.kyushuKm || 0) === 0) {
        return 'west';
      }
    }

    if (deptName === '新青森' && fr.primaryCompany === 'hokkaido' && !fr.isInterCompany) {
      return 'hokkaido';
    }

    return baseCompany;
  }

  function getStationCompanyColor(st) {
    const compKey = getStationCompanyKey(st);
    return JR_COMPANY_COLORS[compKey] || JR_COMPANY_COLORS.east;
  }

  function getStationRepresentativeLineColor(st, companyColor) {
    if (!st || !st.lines || st.lines.length === 0) return 'transparent';
    const regularLineId = st.lines.find(lId => !lId.startsWith('shinkansen-')) || st.lines[0];
    const line = LINES.find(l => l.id === regularLineId);
    if (!line || !line.color) return 'transparent';
    if (line.color.toLowerCase() === companyColor.toLowerCase()) return 'transparent';
    return line.color;
  }

  // common.js の window.showToast へ統合（未読込時のみ軽量フォールバック）
  let pickToastTimer = null;
  function showToast(msg, duration = 2200, type = 'info') {
    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      window.showToast(msg, type, duration);
      return;
    }
    let toast = document.getElementById('pick-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'pick-toast';
      toast.className = 'copy-toast';
      toast.style.position = 'fixed';
      toast.style.bottom = '80px';
      toast.style.left = '50%';
      toast.style.transform = 'translateX(-50%)';
      toast.style.zIndex = '9999';
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.style.display = 'block';
    clearTimeout(pickToastTimer);
    pickToastTimer = setTimeout(() => {
      toast.style.display = 'none';
    }, duration);
  }

  function handleMapPickStation(stId) {
    const st = STATIONS[stId];
    if (!st) return;

    const deptInput = document.getElementById('route-dept-input');
    const destInput = document.getElementById('route-dest-input');
    const deptId = deptInput ? deptInput.getAttribute('data-id') : null;
    const destId = destInput ? destInput.getAttribute('data-id') : null;
    let feedback = '';

    const isCheapestReturn = (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestReturn);

    if (!deptId && (!deptInput || !deptInput.value.trim())) {
      setStationInputValue(deptInput, st);
      feedback = `発駅に設定：${st.name}`;
    } else if (!isCheapestReturn && !destId && (!destInput || !destInput.value.trim())) {
      setStationInputValue(destInput, st);
      feedback = `着駅に設定：${st.name}`;
    } else {
      const viaContainer = document.getElementById('route-via-container');
      const viaInputs = viaContainer ? Array.from(viaContainer.querySelectorAll('.route-station-input')) : [];
      let targetInput = viaInputs.find(inp => !inp.getAttribute('data-id') && !inp.value.trim());
      if (!targetInput) {
        addViaStationRow(st);
      } else {
        setStationInputValue(targetInput, st);
      }
      feedback = (ROUTE_STATE.searchMode === 'cheapest') ? `行きたい駅に追加：${st.name}` : `経由駅に追加：${st.name}`;
    }

    markInputChanged();
    updateShinkansenCandidateChips();
    showToast(feedback);
  }

  // =======================================================
  // 7. 駅詳細選択 & ボトムシート
  // =======================================================
  function selectStation(stId, shouldPan = true, options = {}) {
    if (ROUTE_STATE.mapPickMode && ROUTE_STATE.isOpen) {
      handleMapPickStation(stId);
      return;
    }
    if (REACH_STATE.mapPickMode && REACH_STATE.isOpen && options && options.fromMap) {
      const pickedSt = STATIONS[stId];
      if (pickedSt) {
        setReachOriginStation(pickedSt, { pan: false });
      }
      return;
    }
    const st = STATIONS[stId];
    if (!st) return;

    STATE.selectedStationId = stId;

    // スマホで経路シートまたは距離・運賃シートが開いていれば一時退避 (.is-suspended で二重被り防止)
    if (window.innerWidth <= 768) {
      const routePanel = document.getElementById('route-panel');
      if (routePanel && routePanel.classList.contains('has-result') && !routePanel.classList.contains('is-editing')) {
        let currentSnap = 'half';
        if (routePanel.classList.contains('mobile-sheet-full')) currentSnap = 'full';
        else if (routePanel.classList.contains('mobile-sheet-mini')) currentSnap = 'mini';
        routePanel.dataset.suspendedSnap = currentSnap;
        routePanel.classList.add('is-suspended');
        routePanel.style.transform = 'translateY(100%)';
      }
      const reachPanel = document.getElementById('reach-panel');
      if (reachPanel && REACH_STATE.isOpen) {
        reachPanel.classList.add('is-suspended');
      }
    }

    const sheet = document.getElementById('station-sheet');
    const prefEl = document.getElementById('sheet-pref');
    const kanaEl = document.getElementById('sheet-kana');
    const enEl = document.getElementById('sheet-en');
    const nameEl = document.getElementById('sheet-name');
    const badgesContainer = document.getElementById('sheet-zone-badges');
    const signBand = document.getElementById('sheet-sign-band');
    const signCenter = document.getElementById('sheet-sign-center');

    if (prefEl) prefEl.textContent = st.pref || '';
    if (kanaEl) kanaEl.textContent = st.kana || '';
    if (enEl) enEl.textContent = getStationEnName(st);

    const uiName = getStationUiName(st);
    if (nameEl) {
      nameEl.textContent = uiName;
      nameEl.classList.remove('name-long', 'name-xlong');
      if (uiName.length >= 8) {
        nameEl.classList.add('name-xlong');
      } else if (uiName.length >= 6) {
        nameEl.classList.add('name-long');
      }
    }

    // ゾーンマーク（[山], [区], [京], [阪] 等）の動的描画
    if (badgesContainer) {
      badgesContainer.innerHTML = '';
      if (window.JR_FARE_ENGINE && typeof window.JR_FARE_ENGINE.getStationZoneMarks === 'function') {
        const zoneMarks = window.JR_FARE_ENGINE.getStationZoneMarks(st, STATIONS);
        zoneMarks.forEach(zm => {
          const badge = document.createElement('span');
          badge.className = zm.type === 'yamanote' ? 'zone-mark-yamanote' : 'zone-mark-city';
          badge.textContent = zm.char;
          badge.title = zm.title || '';
          badgesContainer.appendChild(badge);
        });
      }
    }

    // 会社カラー帯と代表路線アクセント色
    const compColor = getStationCompanyColor(st);
    if (signBand) {
      signBand.style.backgroundColor = compColor;
    }
    if (signCenter) {
      const repColor = getStationRepresentativeLineColor(st, compColor);
      signCenter.style.backgroundColor = repColor;
    }

    const linesContainer = document.getElementById('sheet-lines');
    if (linesContainer) {
      linesContainer.innerHTML = '';
      (st.lines || []).forEach(lId => {
        const line = LINES.find(l => l.id === lId);
        if (!line) return;
        const badge = document.createElement('div');
        badge.className = 'line-badge-item';
        badge.style.background = line.color;
        badge.style.color = line.textColor || '#fff';
        badge.innerHTML = `${line.code ? `<span class="line-badge-code">${escapeHtml(line.code)}</span>` : ''} <span>${escapeHtml(line.name)}</span>`;
        linesContainer.appendChild(badge);
      });
    }

    // 乗り入れ路線・隣接駅の統合一覧
    const adjContainer = document.getElementById('sheet-adjacents');
    if (adjContainer) {
      adjContainer.innerHTML = '';
      const adjInfo = adjacentIndex.get(stId) || {};
      const stationLines = st.lines || [];

      if (stationLines.length === 0) {
        adjContainer.innerHTML = '<span class="adj-none" style="color:var(--text-muted);font-size:11px;">起点・終点または単独駅です</span>';
      } else {
        stationLines.forEach(lId => {
          const line = LINES.find(l => l.id === lId);
          if (!line) return;
          const info = adjInfo[lId];

          const prevList = info && Array.isArray(info.prev) ? info.prev : (info && info.prev ? [info.prev] : []);
          const nextList = info && Array.isArray(info.next) ? info.next : (info && info.next ? [info.next] : []);

          const isLoop = !!(line.isLoop || line.id === 'yamanote');

          let linkContent = '';
          if (prevList.length === 0 && nextList.length === 0) {
            linkContent = '<span class="adj-none">単独区間</span>';
          } else {
            const prevHtml = prevList
              .map(id => STATIONS[id] ? `<span class="adj-link" data-id="${escapeHtml(id)}">${escapeHtml(getStationUiName(STATIONS[id]))}</span>` : '')
              .filter(Boolean)
              .join('・');

            const nextHtml = nextList
              .map(id => STATIONS[id] ? `<span class="adj-link" data-id="${escapeHtml(id)}">${escapeHtml(getStationUiName(STATIONS[id]))}</span>` : '')
              .filter(Boolean)
              .join('・');

            if (isLoop) {
              if (prevHtml && nextHtml) {
                linkContent = `← ${prevHtml} / ${nextHtml} →`;
              } else if (prevHtml) {
                linkContent = `← ${prevHtml}`;
              } else if (nextHtml) {
                linkContent = `${nextHtml} →`;
              }
            } else {
              if (prevHtml && nextHtml) {
                linkContent = `← ${prevHtml} / ${nextHtml} →`;
              } else if (prevHtml) {
                linkContent = `← ${prevHtml} <span class="adj-terminal">(終点)</span>`;
              } else if (nextHtml) {
                linkContent = `<span class="adj-terminal">(起点)</span> ${nextHtml} →`;
              }
            }
          }

          const row = document.createElement('div');
          row.className = 'adj-row';
          row.innerHTML = `
            <span class="line-badge-item adj-line-badge" style="background:${escapeHtml(line.color)};color:${escapeHtml(line.textColor || '#fff')};">
              ${line.code ? `<span class="line-badge-code">${escapeHtml(line.code)}</span>` : ''}<span>${escapeHtml(line.name)}</span>
            </span>
            <div class="adj-stations">
              ${linkContent}
            </div>
          `;

          row.querySelectorAll('.adj-link').forEach(link => {
            makeKeyboardActivatable(link, (e) => {
              const target = e.currentTarget || link;
              const nextId = target.getAttribute('data-id');
              if (nextId) selectStation(nextId, true, { preserveExpanded: true });
            });
          });
          adjContainer.appendChild(row);
        });
      }
    }

    updateSelectedStationHighlight(stId, st);

    if (window.innerWidth <= 768) {
      // 1. スマホ幅: visibility: hidden で即時配置しレイアウトを同期確定
      sheet.style.transition = 'none';
      sheet.style.visibility = 'hidden';
      sheet.style.display = 'flex';
      sheet.style.transform = 'translateY(0px)';

      // 2. 同期的に計測
      const sheetRect = sheet.getBoundingClientRect();
      const header = sheet.querySelector('.sheet-header');
      const headerRect = header ? header.getBoundingClientRect() : null;
      const peekVisibleHeight = headerRect ? Math.round(headerRect.bottom - sheetRect.top) : 165;
      const peekY = Math.max(0, Math.round(sheetRect.height - peekVisibleHeight));
      sheet.dataset.peekY = peekY;

      // 3. 展開維持 (preserveExpanded) かどうかの判定
      const keepExpanded = (options && options.preserveExpanded === true) &&
                           sheet.classList.contains('is-expanded');

      const targetY = keepExpanded ? 0 : peekY;
      sheet.style.transform = `translateY(${targetY}px)`;
      sheet.dataset.currentY = targetY;

      if (keepExpanded) {
        sheet.classList.add('is-expanded');
        sheet.classList.remove('is-peek');
      } else {
        sheet.classList.add('is-peek');
        sheet.classList.remove('is-expanded');
      }

      // 4. 可視化
      sheet.style.visibility = 'visible';
    } else {
      sheet.style.display = 'block';
      sheet.style.visibility = 'visible';
      sheet.style.transition = '';
      sheet.style.transform = '';
      sheet.classList.remove('is-peek', 'is-expanded');
    }

    updateStationMarkerSizes();
    updateLabelsVisibility();
    updateSheetRouteActionButtons();
    updateFavoriteStationButtonUI();
    updateStationSheetReachInfo(stId);

    // 5. カメラを可視領域中央へ移動 (シート位置・可視領域が確定した後に実行)
    if (shouldPan) {
      map.flyTo({
        center: [st.lng, st.lat],
        zoom: Math.max(map.getZoom(), 12.5),
        offset: getStationCenterOffset(),
        duration: 600
      });
    }
  }

  function closeStationSheet(options = {}) {
    STATE.selectedStationId = null;
    updateSelectedStationHighlight(null, null);
    const sheet = document.getElementById('station-sheet');
    if (sheet) {
      sheet.style.display = 'none';
      sheet.style.transform = '';
      sheet.style.transition = '';
      sheet.classList.remove('is-peek', 'is-expanded');
    }

    // スマホで退避中の経路パネル・距離運賃パネルがあれば自動復帰
    if (window.innerWidth <= 768 && !options.skipRouteResume) {
      const routePanel = document.getElementById('route-panel');
      if (routePanel && routePanel.classList.contains('is-suspended')) {
        routePanel.classList.remove('is-suspended');
        const snap = routePanel.dataset.suspendedSnap || 'half';
        delete routePanel.dataset.suspendedSnap;
        // 退避前が full の場合は画面を見やすくするため half で復帰
        const resumeSnap = (snap === 'full') ? 'half' : snap;
        if (typeof snapRouteSheet === 'function') {
          snapRouteSheet(resumeSnap, true);
        }
      }
      const reachPanel = document.getElementById('reach-panel');
      if (reachPanel && reachPanel.classList.contains('is-suspended') && REACH_STATE.isOpen) {
        reachPanel.classList.remove('is-suspended');
      }
    }
  }

  // =======================================================
  // 8. 駅名インクリメンタル検索 & スコアリングソート
  // =======================================================
  function searchStations(query, limit = 8, referenceStation = null) {
    if (!query) return [];
    const { nameQuery: q, prefFilter: targetPrefFilter } = normalizeStationSearchQuery(query);
    if (!q) return [];

    const scored = [];
    for (const id in STATIONS) {
      const st = STATIONS[id];
      const name = st._nameNorm || normalizeStationText(st.name);
      const kana = st._kanaNorm || normalizeStationText(st.kana || '');
      const en = st._enNorm || normalizeStationText(getStationEnName(st) || '');

      let score = -1;
      // 1. 駅名完全一致 (最優先)
      if (name === q) {
        score = 10000;
      } else if (kana === q || en === q) {
        // 2. 読み仮名・英名完全一致
        score = 8000;
      } else if (name.startsWith(q)) {
        // 3. 駅名前方一致 (名前が短い＝入力に近いほど上位)
        score = 5000 - (name.length - q.length) * 20;
      } else if (kana.startsWith(q) || en.startsWith(q)) {
        // 4. 読み仮名・英名前方一致
        score = 4000 - (kana.length - q.length) * 10;
      } else if (name.includes(q)) {
        // 5. 駅名部分一致 (出現位置が先頭に近いほど上位)
        score = 2000 - name.indexOf(q) * 20 - (name.length - q.length) * 5;
      } else if (kana.includes(q) || en.includes(q)) {
        // 6. かな・英名部分一致
        const idx = Math.min(
          kana.includes(q) ? kana.indexOf(q) : 99,
          en.includes(q) ? en.indexOf(q) : 99
        );
        score = 1000 - idx * 10;
      }

      if (score > 0) {
        // 都道府県フィルタがある場合のボーナス
        if (targetPrefFilter) {
          const prefAbbr = normalizeStationText(getPrefAbbr(st.pref));
          if (prefAbbr === targetPrefFilter || prefAbbr.startsWith(targetPrefFilter)) {
            score += 20000;
          } else if (prefAbbr.includes(targetPrefFilter)) {
            score += 10000;
          }
        }
        // 路線数による加点 (ターミナル駅・乗換駅を優先)
        const lineCount = (st.lines && Array.isArray(st.lines)) ? st.lines.length : 1;
        score += lineCount * 5;
        // 新幹線駅加点
        const hasShinkansen = st.lines && st.lines.some(lid => lid.startsWith('shinkansen-'));
        if (hasShinkansen) score += 25;

        scored.push({ st, score });
      }
    }

    scored.sort((a, b) => {
      // 基準駅 (発駅) がある場合
      if (referenceStation && referenceStation.lat != null && referenceStation.lng != null) {
        // 同名駅同士の比較: 発駅からの直線距離が近い方を最優先
        if (a.st.name === b.st.name) {
          const distA = Math.hypot(a.st.lat - referenceStation.lat, a.st.lng - referenceStation.lng);
          const distB = Math.hypot(b.st.lat - referenceStation.lat, b.st.lng - referenceStation.lng);
          return distA - distB;
        }
      }
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      // スコア同点時のタイブレーク: 発駅からの距離が近い順
      if (referenceStation && referenceStation.lat != null && referenceStation.lng != null) {
        const distA = Math.hypot(a.st.lat - referenceStation.lat, a.st.lng - referenceStation.lng);
        const distB = Math.hypot(b.st.lat - referenceStation.lat, b.st.lng - referenceStation.lng);
        return distA - distB;
      }
      return 0;
    });

    return scored.slice(0, limit).map(item => item.st);
  }

  function setupSearch() {
    const input = document.getElementById('station-search');
    const results = document.getElementById('search-results');
    const clearBtn = document.getElementById('search-clear');
    if (input) attachStationGhostOverlay(input);

    let selectedIndex = -1;
    let currentMatches = [];

    function updateHighlight() {
      const items = results.querySelectorAll('.search-item');
      items.forEach((item, idx) => {
        if (idx === selectedIndex) {
          item.classList.add('active');
          item.scrollIntoView({ block: 'nearest' });
        } else {
          item.classList.remove('active');
        }
      });
    }

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      clearBtn.style.display = q ? 'block' : 'none';
      selectedIndex = -1;
      currentMatches = [];

      if (!q) {
        results.style.display = 'none';
        return;
      }

      currentMatches = searchStations(q, 8);

      if (currentMatches.length === 0) {
        results.innerHTML = '<div style="padding:10px 14px;color:var(--text-muted);font-size:12px;">該当する駅が見つかりません</div>';
        results.style.display = 'block';
        return;
      }

      results.innerHTML = '';
      currentMatches.forEach((st, idx) => {
        const item = document.createElement('div');
        item.className = `search-item ${idx === 0 ? 'active' : ''}`;
        item.innerHTML = `
          <div class="search-item-info">
            <span class="search-item-name">${escapeHtml(getStationUiName(st))}</span>
            <span class="search-item-kana">${escapeHtml(st.kana || '')}</span>
          </div>
          <span class="search-item-pref">${escapeHtml(st.pref || '')}</span>
        `;
        item.addEventListener('mouseenter', () => {
          selectedIndex = idx;
          updateHighlight();
        });
        item.addEventListener('click', () => {
          setStationInputValue(input, st);
          clearBtn.style.display = 'block';
          results.style.display = 'none';
          selectStation(st.id);
        });
        results.appendChild(item);
      });

      selectedIndex = 0; // 先頭候補をデフォルトで選択状態に
      results.style.display = 'block';
    });

    input.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const isDropdownOpen = results.style.display !== 'none' && currentMatches.length > 0;

      if (e.key === 'ArrowDown') {
        if (isDropdownOpen) {
          e.preventDefault();
          selectedIndex = (selectedIndex + 1) % currentMatches.length;
          updateHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        if (isDropdownOpen) {
          e.preventDefault();
          selectedIndex = (selectedIndex - 1 + currentMatches.length) % currentMatches.length;
          updateHighlight();
        }
      } else if (e.key === 'Enter') {
        if (isDropdownOpen && selectedIndex >= 0 && selectedIndex < currentMatches.length) {
          e.preventDefault();
          const targetSt = currentMatches[selectedIndex];
          setStationInputValue(input, targetSt);
          clearBtn.style.display = 'block';
          results.style.display = 'none';
          selectStation(targetSt.id);
        } else {
          const val = input.value.trim();
          if (val) {
            const matches = searchStations(val, 1);
            if (matches.length > 0) {
              const targetSt = matches[0];
              setStationInputValue(input, targetSt);
              clearBtn.style.display = 'block';
              results.style.display = 'none';
              selectStation(targetSt.id);
            }
          }
        }
      } else if (e.key === 'Escape') {
        if (results.style.display !== 'none') {
          e.preventDefault();
          results.style.display = 'none';
        }
      }
    });

    clearBtn.addEventListener('click', () => {
      clearStationInputValue(input);
      clearBtn.style.display = 'none';
      results.style.display = 'none';
      input.focus();
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.header-search')) {
        results.style.display = 'none';
      }
    });
  }

  // =======================================================
  // 9. イベントハンドラー & コントロール
  // =======================================================
  function setupStationSheetMobileInteractions() {
    const sheet = document.getElementById('station-sheet');
    if (!sheet) return;

    let isDragging = false;
    let startY = 0;
    let startTranslateY = 0;
    let lastY = 0;
    let lastTime = 0;
    let moved = false;
    let lastStationTouchEndTime = 0;

    function snapTo(targetY) {
      sheet.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = `translateY(${targetY}px)`;
      sheet.dataset.currentY = targetY;
      if (targetY === 0) {
        sheet.classList.add('is-expanded');
        sheet.classList.remove('is-peek');
      } else {
        sheet.classList.add('is-peek');
        sheet.classList.remove('is-expanded');
      }
    }

    function slideOutAndClose() {
      sheet.style.transition = 'transform 0.22s ease-out';
      const sheetHeight = sheet.offsetHeight || Math.round(window.innerHeight * 0.7);
      sheet.style.transform = `translateY(${sheetHeight + 50}px)`;
      setTimeout(() => {
        closeStationSheet();
      }, 220);
    }

    function onTouchStart(e) {
      if (window.innerWidth > 768) return;
      if (e.touches.length !== 1) return;
      if (e.target.closest('button') || e.target.closest('.adj-link')) return;

      const touch = e.touches[0];
      startY = touch.clientY;
      lastY = touch.clientY;
      lastTime = performance.now();
      moved = false;

      const peekY = parseFloat(sheet.dataset.peekY) || 200;
      let curY = parseFloat(sheet.dataset.currentY);
      if (isNaN(curY)) {
        curY = peekY;
      }
      startTranslateY = curY;
      sheet.style.transition = 'none';
      isDragging = true;
    }

    function onTouchMove(e) {
      if (!isDragging || window.innerWidth > 768) return;
      const touch = e.touches[0];
      const deltaY = touch.clientY - startY;
      if (Math.abs(deltaY) > 6) {
        moved = true;
      }

      const sheetHeight = sheet.offsetHeight || Math.round(window.innerHeight * 0.7);
      let nextY = startTranslateY + deltaY;
      // 下限を peekY で頭打ちにせず、画面外方向 (sheetHeight + 30) まで引き下げ可能
      nextY = Math.max(0, Math.min(sheetHeight + 30, nextY));

      sheet.style.transform = `translateY(${nextY}px)`;
      sheet.dataset.currentY = nextY;

      lastY = touch.clientY;
      lastTime = performance.now();

      if (e.cancelable) e.preventDefault();
    }

    function onTouchEnd(e) {
      if (!isDragging || window.innerWidth > 768) return;
      isDragging = false;

      const peekY = parseFloat(sheet.dataset.peekY) || 200;
      const curY = parseFloat(sheet.dataset.currentY) || 0;

      // タップ判定 (移動量 < 8px)
      if (!moved) {
        if (e.cancelable) e.preventDefault();
        lastStationTouchEndTime = Date.now();
        if (curY >= peekY * 0.5) {
          snapTo(0);
        } else {
          snapTo(peekY);
        }
        return;
      }

      // スワイプ速度 (フリック) 判定
      const endY = e.changedTouches[0] ? e.changedTouches[0].clientY : lastY;
      const elapsed = Math.max(1, performance.now() - lastTime);
      const velocity = (endY - lastY) / elapsed; // px/ms

      // 下引き下げ量大 (curY > peekY + 48) または Peek付近からの下フリック (velocity > 0.3) で閉じる
      if (curY > peekY + 48 || (velocity > 0.3 && curY >= peekY * 0.8)) {
        slideOutAndClose();
        return;
      }

      if (velocity < -0.3) {
        // 高速上スワイプ -> Expanded
        snapTo(0);
      } else if (velocity > 0.3) {
        // 高速下スワイプ -> Peek
        snapTo(peekY);
      } else {
        // 位置判定 (50% 閾値)
        if (curY < peekY * 0.5) {
          snapTo(0);
        } else {
          snapTo(peekY);
        }
      }
    }

    const topBar = document.getElementById('sheet-top-bar');
    const header = sheet.querySelector('.sheet-header');
    const handle = document.getElementById('sheet-handle');

    [topBar, header, handle].forEach(el => {
      if (!el) return;
      el.addEventListener('touchstart', onTouchStart, { passive: true });
      el.addEventListener('touchmove', onTouchMove, { passive: false });
      el.addEventListener('touchend', onTouchEnd, { passive: false });
      el.addEventListener('touchcancel', () => {
        if (isDragging) {
          isDragging = false;
          const peekY = parseFloat(sheet.dataset.peekY) || 200;
          snapTo(peekY);
        }
      });
    });
  }

  // =======================================================
  // スマホ経路検索ボトムシート (Mini / Half / Full 3段階スナップ & 連続ドラッグ)
  // =======================================================
  function getRouteSheetDimensions() {
    const panel = document.getElementById('route-panel');
    if (!panel) return { panelHeight: 0, fullY: 0, halfY: 0, miniY: 0 };
    const panelHeight = panel.offsetHeight || Math.round(window.innerHeight * 0.82);
    const fullY = 0;
    const halfY = Math.max(0, Math.round(panelHeight - window.innerHeight * 0.46));
    const summaryBar = document.getElementById('route-mobile-summary-bar');
    let miniVisibleHeight = 60;
    if (summaryBar && panel) {
      const summaryRect = summaryBar.getBoundingClientRect();
      const panelRect = panel.getBoundingClientRect();
      if (summaryRect.bottom > panelRect.top) {
        miniVisibleHeight = Math.round(summaryRect.bottom - panelRect.top) + 6;
      }
    }
    const miniY = Math.max(0, Math.round(panelHeight - miniVisibleHeight));
    return { panelHeight, fullY, halfY, miniY };
  }

  function snapRouteSheet(targetState, animate = true) {
    const panel = document.getElementById('route-panel');
    if (!panel || window.innerWidth > 768) return;
    panel.classList.remove('is-suspended');
    delete panel.dataset.suspendedSnap;

    const dims = getRouteSheetDimensions();
    let targetY = dims.halfY;
    if (targetState === 'full') targetY = dims.fullY;
    else if (targetState === 'mini') targetY = dims.miniY;
    else if (targetState === 'half') targetY = dims.halfY;
    else if (typeof targetState === 'number') targetY = targetState;

    if (animate) {
      panel.style.transition = 'transform 0.26s cubic-bezier(0.22, 1, 0.36, 1)';
    } else {
      panel.style.transition = 'none';
    }
    panel.style.transform = `translateY(${targetY}px)`;
    panel.dataset.currentY = targetY;

    const panelBody = panel.querySelector('.route-panel-body');
    if (panelBody) {
      if (targetY === dims.halfY) {
        panelBody.style.paddingBottom = (dims.halfY + 20) + 'px';
      } else {
        panelBody.style.paddingBottom = '20px';
      }
    }

    panel.classList.remove('mobile-sheet-full', 'mobile-sheet-half', 'mobile-sheet-mini');
    if (targetY === dims.fullY) {
      panel.classList.add('mobile-sheet-full');
      closeStationSheet({ skipRouteResume: true });
    } else if (targetY === dims.miniY) {
      panel.classList.add('mobile-sheet-mini');
    } else {
      panel.classList.add('mobile-sheet-half');
      closeStationSheet({ skipRouteResume: true });
    }
    fitTicketRowWidth();
    fitValidityWidth();
    fitStopoverWidth();
  }

  function restoreRouteSheetHalfNoFlicker() {
    const panel = document.getElementById('route-panel');
    if (!panel || window.innerWidth > 768) return;
    panel.classList.remove('is-editing', 'is-suspended');
    delete panel.dataset.suspendedSnap;
    panel.style.visibility = 'hidden';
    panel.style.transition = 'none';
    const dims = getRouteSheetDimensions();
    panel.style.transform = `translateY(${dims.halfY}px)`;
    panel.dataset.currentY = dims.halfY;
    panel.classList.remove('mobile-sheet-full', 'mobile-sheet-mini');
    panel.classList.add('mobile-sheet-half');
    const panelBody = panel.querySelector('.route-panel-body');
    if (panelBody) {
      panelBody.style.paddingBottom = (dims.halfY + 20) + 'px';
    }
    void panel.offsetHeight; // force reflow
    panel.style.visibility = '';
    fitTicketRowWidth();
    fitValidityWidth();
    fitStopoverWidth();
  }

  function setupRouteSheetMobileInteractions() {
    const panel = document.getElementById('route-panel');
    const handle = document.getElementById('route-sheet-handle');
    const summaryBar = document.getElementById('route-mobile-summary-bar');
    const panelHeader = panel ? panel.querySelector('.route-panel-header') : null;
    const btnModify = document.getElementById('btn-route-modify');
    const btnSummaryClear = document.getElementById('btn-route-summary-clear');

    if (!panel) return;

    if (btnModify) {
      btnModify.addEventListener('click', (e) => {
        e.stopPropagation();
        panel.classList.add('is-editing');
        panel.style.transform = '';
        panel.style.transition = '';
        setSearchButtonEnabled(true);
      });
    }

    if (btnSummaryClear) {
      btnSummaryClear.addEventListener('click', (e) => {
        e.stopPropagation();
        clearRouteEngineUI();
      });
    }

    let isDragging = false;
    let dragMode = null; // 'result' | 'input'
    let startY = 0;
    let startTranslateY = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocityY = 0;
    let moved = false;
    let lastTouchEndTime = 0;

    function slideOutAndClose() {
      panel.style.transition = 'transform 0.22s ease-out';
      const panelHeight = panel.offsetHeight || window.innerHeight;
      panel.style.transform = `translateY(${panelHeight + 50}px)`;
      setTimeout(() => {
        toggleRoutePanel(false);
      }, 220);
    }

    function onTouchStart(e) {
      if (window.innerWidth > 768) return;
      if (e.target.closest('button') || e.target.closest('input')) return;
      if (e.touches.length !== 1) return;

      const isResult = panel.classList.contains('has-result') && !panel.classList.contains('is-editing');
      dragMode = isResult ? 'result' : 'input';

      startY = e.touches[0].clientY;
      lastY = startY;
      lastTime = Date.now();
      velocityY = 0;
      moved = false;
      isDragging = true;
      panel.style.transition = 'none';

      if (dragMode === 'result') {
        const dims = getRouteSheetDimensions();
        const currentY = parseFloat(panel.dataset.currentY);
        startTranslateY = !isNaN(currentY) ? currentY : dims.halfY;
      } else {
        startTranslateY = 0;
      }
    }

    function onTouchMove(e) {
      if (!isDragging || window.innerWidth > 768) return;
      const curY = e.touches[0].clientY;
      const diffY = curY - startY;

      if (Math.abs(diffY) > 5) {
        moved = true;
        if (e.cancelable) e.preventDefault();
      }

      if (dragMode === 'result') {
        const dims = getRouteSheetDimensions();
        const rawY = startTranslateY + diffY;
        const clampedY = Math.max(0, Math.min(dims.panelHeight + 40, rawY));
        panel.style.transform = `translateY(${clampedY}px)`;
        panel.dataset.currentY = clampedY;
      } else {
        const nextY = Math.max(0, diffY);
        panel.style.transform = `translateY(${nextY}px)`;
      }

      const now = Date.now();
      const dt = now - lastTime;
      if (dt > 0) {
        velocityY = (curY - lastY) / dt;
        lastY = curY;
        lastTime = now;
      }
    }

    function onTouchEnd(e) {
      if (!isDragging || window.innerWidth > 768) return;
      isDragging = false;
      const endY = e.changedTouches[0] ? e.changedTouches[0].clientY : lastY;
      const diffY = endY - startY;

      if (dragMode === 'result') {
        const dims = getRouteSheetDimensions();
        const curY = parseFloat(panel.dataset.currentY);
        const currentY = !isNaN(curY) ? curY : dims.halfY;

        // タップ判定 (移動量 8px 未満)
        if (!moved || Math.abs(diffY) < 8) {
          if (e.cancelable) e.preventDefault();
          lastTouchEndTime = Date.now();
          // Mini → Half → Full → Half サイクル
          if (panel.classList.contains('mobile-sheet-mini') || Math.abs(currentY - dims.miniY) < 30) {
            snapRouteSheet('half', true);
          } else if (panel.classList.contains('mobile-sheet-half') || Math.abs(currentY - dims.halfY) < 30) {
            snapRouteSheet('full', true);
          } else {
            snapRouteSheet('half', true);
          }
          return;
        }

        // 下スワイプ閉じる判定 (miniY + 45px 超過、または Mini 付近からの下フリック)
        if (currentY > dims.miniY + 45 || (velocityY > 0.35 && currentY >= dims.miniY - 15)) {
          slideOutAndClose();
          return;
        }

        // フリック速度判定
        if (velocityY < -0.35) {
          if (currentY > (dims.miniY + dims.halfY) / 2) {
            snapRouteSheet('half', true);
          } else {
            snapRouteSheet('full', true);
          }
        } else if (velocityY > 0.35) {
          if (currentY < (dims.fullY + dims.halfY) / 2) {
            snapRouteSheet('half', true);
          } else {
            snapRouteSheet('mini', true);
          }
        } else {
          // 最寄り位置へスナップ
          const candidates = [
            { state: 'full', y: dims.fullY, dist: Math.abs(currentY - dims.fullY) },
            { state: 'half', y: dims.halfY, dist: Math.abs(currentY - dims.halfY) },
            { state: 'mini', y: dims.miniY, dist: Math.abs(currentY - dims.miniY) }
          ];
          candidates.sort((a, b) => a.dist - b.dist);
          snapRouteSheet(candidates[0].state, true);
        }
      } else {
        // 入力・編集モード: 70px 以上引き下げ、または下フリック (velocityY > 0.35 かつ diffY > 20)
        if (diffY >= 70 || (velocityY > 0.35 && diffY > 20)) {
          slideOutAndClose();
        } else {
          panel.style.transition = 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)';
          panel.style.transform = 'translateY(0)';
          setTimeout(() => {
            panel.style.transform = '';
            panel.style.transition = '';
          }, 240);
        }
      }
    }

    [handle, summaryBar, panelHeader].forEach(el => {
      if (!el) return;
      el.addEventListener('click', (e) => {
        if (Date.now() - lastTouchEndTime < 450) return;
        if (e.target.closest('button') || e.target.closest('input')) return;
        if (!panel.classList.contains('has-result') || panel.classList.contains('is-editing')) return;
        const dims = getRouteSheetDimensions();
        const curY = parseFloat(panel.dataset.currentY);
        const currentY = !isNaN(curY) ? curY : dims.halfY;
        if (panel.classList.contains('mobile-sheet-mini') || Math.abs(currentY - dims.miniY) < 30) {
          snapRouteSheet('half', true);
        } else if (panel.classList.contains('mobile-sheet-half') || Math.abs(currentY - dims.halfY) < 30) {
          snapRouteSheet('full', true);
        } else {
          snapRouteSheet('half', true);
        }
      });
      el.addEventListener('touchstart', onTouchStart, { passive: true });
      el.addEventListener('touchmove', onTouchMove, { passive: false });
      el.addEventListener('touchend', onTouchEnd, { passive: false });
      el.addEventListener('touchcancel', () => {
        if (isDragging) {
          isDragging = false;
          if (dragMode === 'result') {
            snapRouteSheet('half', true);
          } else {
            panel.style.transform = '';
            panel.style.transition = '';
          }
        }
      });
    });
  }

  // =======================================================
  // エリアジャンプ選択ポップオーバー
  // =======================================================
  const AREA_PRESET_ITEMS = [
    { key: 'japan', label: '全国' },
    { key: 'hokkaido', label: '北海道' },
    { key: 'tohoku', label: '東北' },
    { key: 'kanto', label: '関東' },
    { key: 'tokai', label: '東海' },
    { key: 'kansai', label: '関西' },
    { key: 'chugoku', label: '中国' },
    { key: 'shikoku', label: '四国' },
    { key: 'kyushu', label: '九州' }
  ];

  function initAreaPresetMenu() {
    const btnReset = document.getElementById('btn-zoom-reset');
    const menu = document.getElementById('area-preset-menu');
    const listEl = document.getElementById('area-preset-list');
    if (!btnReset || !menu || !listEl) return;

    function renderMenuItems() {
      listEl.innerHTML = '';
      const current = STATE.currentPreset || 'kanto';
      AREA_PRESET_ITEMS.forEach(item => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `area-menu-item ${item.key === current ? 'active' : ''}`;
        btn.textContent = item.label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          STATE.currentPreset = item.key;
          const preset = PRESETS[item.key] || PRESETS.kanto;
          if (preset && map) {
            map.flyTo({ center: preset.center, zoom: preset.zoom, duration: 700 });
          }
          menu.style.display = 'none';
        });
        listEl.appendChild(btn);
      });
    }

    btnReset.addEventListener('click', (e) => {
      e.stopPropagation();
      const zoneMenu = document.getElementById('zone-layer-menu');
      if (zoneMenu) zoneMenu.style.display = 'none';
      const isVisible = menu.style.display !== 'none';
      if (isVisible) {
        menu.style.display = 'none';
      } else {
        renderMenuItems();
        menu.style.display = 'flex';
      }
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#area-preset-menu') && !e.target.closest('#btn-zoom-reset')) {
        menu.style.display = 'none';
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.style.display !== 'none') {
        e.preventDefault();
        menu.style.display = 'none';
      }
    });
  }

  function initZoneLayerMenu() {
    const btnToggle = document.getElementById('btn-toggle-zone-layers');
    const menu = document.getElementById('zone-layer-menu');
    const chkSuburban = document.getElementById('chk-layer-suburban');
    const chkCityZones = document.getElementById('chk-layer-city-zones');
    if (!btnToggle || !menu) return;

    function syncButtonActiveState() {
      btnToggle.classList.toggle('active', !!(STATE.showSuburbanLayer || STATE.showCityZonesLayer));
    }

    if (chkSuburban) {
      chkSuburban.checked = !!STATE.showSuburbanLayer;
      chkSuburban.addEventListener('change', (e) => {
        STATE.showSuburbanLayer = e.target.checked;
        applyZoneOverlayVisibility();
        syncButtonActiveState();
      });
    }

    if (chkCityZones) {
      chkCityZones.checked = !!STATE.showCityZonesLayer;
      chkCityZones.addEventListener('change', (e) => {
        STATE.showCityZonesLayer = e.target.checked;
        applyZoneOverlayVisibility();
        syncButtonActiveState();
      });
    }

    btnToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const areaMenu = document.getElementById('area-preset-menu');
      if (areaMenu) areaMenu.style.display = 'none';
      const isVisible = menu.style.display !== 'none';
      menu.style.display = isVisible ? 'none' : 'flex';
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#zone-layer-menu') && !e.target.closest('#btn-toggle-zone-layers')) {
        menu.style.display = 'none';
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.style.display !== 'none') {
        e.preventDefault();
        menu.style.display = 'none';
      }
    });

    syncButtonActiveState();
  }

  function setupMobileZoomGuard() {
    if (document._jrMobileZoomGuardBound) return;
    document._jrMobileZoomGuardBound = true;

    const isTouchInsideMap = (touchList) => {
      if (!touchList || touchList.length === 0) return false;
      return Array.from(touchList).every(t => t && t.target && t.target.closest && t.target.closest('#map'));
    };

    const preventNonMapGesture = (e) => {
      if (!e.target || !e.target.closest || !e.target.closest('#map')) {
        if (e.cancelable) e.preventDefault();
      }
    };

    document.addEventListener('gesturestart', preventNonMapGesture, { passive: false });
    document.addEventListener('gesturechange', preventNonMapGesture, { passive: false });
    document.addEventListener('gestureend', preventNonMapGesture, { passive: false });

    document.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches.length > 1 && !isTouchInsideMap(e.touches)) {
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });

    document.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches.length > 1 && !isTouchInsideMap(e.touches)) {
        if (e.cancelable) e.preventDefault();
      }
    }, { passive: false });
  }

  function setupEventHandlers() {
    setupSearch();
    setupMobileZoomGuard();
    setupStationSheetMobileInteractions();
    setupRouteSheetMobileInteractions();
    setupTicketViaTooltipInteractions();
    initAreaPresetMenu();
    initZoneLayerMenu();
    updateSearchPlaceholder();

    const btnToggleRouteBg = document.getElementById('btn-toggle-route-bg');
    if (btnToggleRouteBg) {
      btnToggleRouteBg.addEventListener('click', () => {
        ROUTE_STATE.dimBackground = !ROUTE_STATE.dimBackground;
        applyRouteBackgroundStyle();
      });
    }

    const btnToggleShinkansen = document.getElementById('btn-toggle-shinkansen');
    if (btnToggleShinkansen) {
      btnToggleShinkansen.addEventListener('click', () => {
        STATE.showShinkansen = !STATE.showShinkansen;
        if (!STATE.showShinkansen && STATE.selectedLineId) {
          const selLine = LINES.find(l => l.id === STATE.selectedLineId);
          if (selLine && (selLine.category === 'shinkansen' || selLine.id.startsWith('shinkansen-'))) {
            closeLineBanner();
          }
        }
        applyShinkansenVisibility();
      });
      updateShinkansenToggleButtonUI();
    }

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      map.zoomIn();
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      map.zoomOut();
    });
    const btnCompass = document.getElementById('btn-map-compass');
    if (btnCompass) {
      btnCompass.addEventListener('click', () => {
        if (map && typeof map.resetNorth === 'function') {
          map.resetNorth({ duration: 400 });
        }
      });
    }

    document.getElementById('btn-sheet-close').addEventListener('click', closeStationSheet);

    document.getElementById('btn-focus-station').addEventListener('click', () => {
      if (STATE.selectedStationId) {
        const st = STATIONS[STATE.selectedStationId];
        if (st) {
          map.easeTo({
            center: [st.lng, st.lat],
            offset: getStationCenterOffset(),
            duration: 400
          });
        }
      }
    });

    document.getElementById('btn-banner-close').addEventListener('click', closeLineBanner);

    window.addEventListener('resize', () => {
      updateLabelsVisibility();
      updateResponsiveLayerZooms();
      updateSearchPlaceholder();
      fitTicketRowWidth();
      fitTicketViaWidth();
      fitValidityWidth();
      fitStopoverWidth();
      const sheet = document.getElementById('station-sheet');
      if (sheet && sheet.style.display !== 'none') {
        if (window.innerWidth <= 768) {
          const sheetHeight = sheet.offsetHeight || sheet.getBoundingClientRect().height;
          const header = sheet.querySelector('.sheet-header');
          const sheetRect = sheet.getBoundingClientRect();
          const headerRect = header ? header.getBoundingClientRect() : null;
          const peekVisibleHeight = headerRect ? Math.round(headerRect.bottom - sheetRect.top) : 165;
          const peekY = Math.max(0, sheetHeight - peekVisibleHeight);
          sheet.dataset.peekY = peekY;
          if (sheet.classList.contains('is-peek')) {
            sheet.style.transform = `translateY(${peekY}px)`;
            sheet.dataset.currentY = peekY;
          }
        } else {
          sheet.style.transform = '';
          sheet.style.transition = '';
        }
      }

      const routePanel = document.getElementById('route-panel');
      if (routePanel && routePanel.classList.contains('has-result') && !routePanel.classList.contains('is-editing')) {
        if (window.innerWidth <= 768) {
          const currentSnap = routePanel.classList.contains('mobile-sheet-full') ? 'full' : (routePanel.classList.contains('mobile-sheet-mini') ? 'mini' : 'half');
          snapRouteSheet(currentSnap, false);
        } else {
          routePanel.style.transform = '';
          routePanel.style.transition = '';
        }
      }
      if (typeof syncReachCompactUI === 'function') {
        syncReachCompactUI();
      }
    });

    // グローバルキーボードショートカット (Ctrl/Cmd+Enter, /, Escape段階解除)
    document.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (ROUTE_STATE.isOpen) {
          e.preventDefault();
          document.querySelectorAll('.route-suggest-dropdown').forEach(dd => { dd.style.display = 'none'; });
          executeRouteSearch();
        }
        return;
      }

      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const active = document.activeElement;
        const tag = active ? active.tagName.toLowerCase() : '';
        const isEditable = !!(active && (tag === 'input' || tag === 'textarea' || tag === 'select' || active.isContentEditable));
        if (!isEditable) {
          const searchInput = document.getElementById('station-search');
          if (searchInput) {
            e.preventDefault();
            searchInput.focus();
            if (searchInput.value) {
              try { searchInput.select(); } catch (err) {}
            }
          }
        }
        return;
      }

      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        const imgModal = document.getElementById('ticket-image-save-modal');
        if (imgModal) return;
        const favModal = document.getElementById('favorite-save-modal');
        if (favModal && favModal.style.display !== 'none') return;
        if (ROUTE_STATE.splitModalOpen) return;
        const openDropdowns = Array.from(document.querySelectorAll('.route-suggest-dropdown, #search-results'))
          .filter(el => el.style.display !== 'none');
        if (openDropdowns.length > 0) {
          openDropdowns.forEach(el => { el.style.display = 'none'; });
          return;
        }

        const sheet = document.getElementById('station-sheet');
        if (sheet && sheet.style.display !== 'none') {
          closeStationSheet();
          return;
        }

        if (ROUTE_STATE.isOpen) {
          if (ROUTE_STATE.mapPickMode) {
            setMapPickMode(false);
            return;
          }
          toggleRoutePanel(false);
        }
      }
    });
  }

  // ローカル日付文字列 (YYYY-MM-DD) 取得
  function getLocalISODate(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  // =======================================================
  // 8.5 距離・運賃マップ（等距離・等運賃到達圏色分け表示）
  // =======================================================
  const REACH_DISTANCE_BINS = [
    { id: 'd1', min: 0, max: 20, colorStart: '#38bdf8', colorEnd: '#0369a1', label: '0〜20 km', chipLabel: '〜20km', limit: 20 },
    { id: 'd2', min: 20, max: 50, colorStart: '#34d399', colorEnd: '#065f46', label: '20〜50 km', chipLabel: '〜50km', limit: 50 },
    { id: 'd3', min: 50, max: 100, colorStart: '#a3e635', colorEnd: '#3f6212', label: '50〜100 km', chipLabel: '〜100km', limit: 100 },
    { id: 'd4', min: 100, max: 200, colorStart: '#fbbf24', colorEnd: '#b45309', label: '100〜200 km', chipLabel: '〜200km', limit: 200 },
    { id: 'd5', min: 200, max: 400, colorStart: '#fb923c', colorEnd: '#c2410c', label: '200〜400 km', chipLabel: '〜400km', limit: 400 },
    { id: 'd6', min: 400, max: Infinity, colorStart: '#f87171', colorEnd: '#991b1b', capMax: 1200, label: '400 km超', chipLabel: null, limit: null }
  ];

  const REACH_FARE_BINS = [
    { id: 'f1', min: 0, max: 500, colorStart: '#38bdf8', colorEnd: '#0369a1', label: '〜¥500', chipLabel: '〜¥500', limit: 500 },
    { id: 'f2', min: 500, max: 1000, colorStart: '#34d399', colorEnd: '#065f46', label: '〜¥1,000', chipLabel: '〜¥1,000', limit: 1000 },
    { id: 'f3', min: 1000, max: 2000, colorStart: '#a3e635', colorEnd: '#3f6212', label: '〜¥2,000', chipLabel: '〜¥2,000', limit: 2000 },
    { id: 'f4', min: 2000, max: 4000, colorStart: '#fbbf24', colorEnd: '#b45309', label: '〜¥4,000', chipLabel: '〜¥4,000', limit: 4000 },
    { id: 'f5', min: 4000, max: 8000, colorStart: '#fb923c', colorEnd: '#c2410c', label: '〜¥8,000', chipLabel: '〜¥8,000', limit: 8000 },
    { id: 'f6', min: 8000, max: Infinity, colorStart: '#f87171', colorEnd: '#991b1b', capMax: 18000, label: '¥8,000超', chipLabel: null, limit: null }
  ];

  let cachedReachLineTemplates = null;

  function getReachLineTemplates() {
    if (cachedReachLineTemplates) return cachedReachLineTemplates;
    const templates = [];
    const TRACKS = window.JR_TRACKS || {};
    const routeEngine = window.JR_ROUTE_ENGINE;
    if (!routeEngine || !routeEngine.getSegmentCoords) {
      cachedReachLineTemplates = templates;
      return templates;
    }

    LINES.forEach(line => {
      const isShinkansen = (line.category === 'shinkansen');
      const offsetMeters = line.trackOffset || 0;
      const chains = [line.stations, ...(line.branches || [])];

      chains.forEach(stIds => {
        if (!stIds || !Array.isArray(stIds) || stIds.length < 2) return;
        const pairs = [];
        for (let i = 0; i < stIds.length - 1; i++) {
          pairs.push([stIds[i], stIds[i + 1]]);
        }
        if (line.isLoop && stIds.length > 2 && stIds[0] !== stIds[stIds.length - 1]) {
          pairs.push([stIds[stIds.length - 1], stIds[0]]);
        }

        pairs.forEach(([u, v]) => {
          const stU = STATIONS[u];
          const stV = STATIONS[v];
          if (!stU || !stV) return;

          const rawSeg = routeEngine.getSegmentCoords(TRACKS, STATIONS, line.id, u, v, LINES);
          if (!rawSeg || rawSeg.length < 2) return;
          const latlngs = rawSeg.map(pt => (pt[0] > 90 ? [pt[1], pt[0]] : pt));
          const offsetLatLngs = offsetMeters !== 0 ? offsetLineMeters(latlngs, offsetMeters) : latlngs;
          const lnglats = offsetLatLngs.map(pt => [pt[1], pt[0]]);

          templates.push({
            u,
            v,
            isShinkansen,
            tMid: 0.5,
            coords: lnglats
          });
        });
      });
    });

    cachedReachLineTemplates = templates;
    return templates;
  }

  const REACH_STATE = {
    isOpen: false,
    isMobileCompact: false,
    originId: null,
    mode: 'distance',     // 'distance' | 'fare'
    useShinkansen: false,
    mapPickMode: false,
    filterType: 'all',    // 'all' | 'max' | 'bin' | 'exact'
    filterMaxValue: null,
    filterBinIdx: -1,
    filterExactFare: null,
    filterSliderIdx: -1,
    fareSteps: [],
    fareStationsIndex: new Map(),
    maxReachKm: 1000,
    currentResult: null,
    cache: new Map()
  };

  let cachedLineUniqueStationLists = null;
  let cachedReachLineLookupMap = null;
  let reachStationRafId = 0;
  let reachLineDebounceTimer = null;
  let reachSliderDebounceTimer = null;
  let lastReachBaseLayersVisible = null;

  function cancelReachSliderPending() {
    if (reachStationRafId) {
      cancelAnimationFrame(reachStationRafId);
      reachStationRafId = 0;
    }
    if (reachLineDebounceTimer) {
      clearTimeout(reachLineDebounceTimer);
      reachLineDebounceTimer = null;
    }
    if (reachSliderDebounceTimer) {
      clearTimeout(reachSliderDebounceTimer);
      reachSliderDebounceTimer = null;
    }
  }

  function getReachLineLookupMap() {
    if (cachedReachLineLookupMap) return cachedReachLineLookupMap;
    cachedReachLineLookupMap = new Map();
    LINES.forEach(line => {
      if (line && line.id) cachedReachLineLookupMap.set(line.id, line);
    });
    return cachedReachLineLookupMap;
  }

  function getLineUniqueStationLists() {
    if (cachedLineUniqueStationLists) return cachedLineUniqueStationLists;
    cachedLineUniqueStationLists = LINES.map(line => {
      const seen = new Set();
      const stationIds = [];
      const addList = (arr) => {
        if (!Array.isArray(arr)) return;
        for (let i = 0; i < arr.length; i++) {
          const id = arr[i];
          if (id && !seen.has(id)) {
            seen.add(id);
            stationIds.push(id);
          }
        }
      };
      addList(line.stations);
      if (Array.isArray(line.branches)) {
        line.branches.forEach(addList);
      }
      return {
        line,
        isShinkansen: line.category === 'shinkansen',
        stationIds
      };
    });
    return cachedLineUniqueStationLists;
  }

  function isReachMapActive() {
    return !!(REACH_STATE.isOpen && REACH_STATE.originId && REACH_STATE.currentResult);
  }

  function getReachTooltipText(stId) {
    if (!stId || !isReachMapActive() || !REACH_STATE.currentResult) return '';
    const st = STATIONS[stId];
    if (!st) return '';
    const uiName = getStationUiName(st);
    if (stId === REACH_STATE.originId) {
      return `${uiName}（基準駅 / 0.0 km）`;
    }
    const info = REACH_STATE.currentResult.stations.get(stId);
    if (!info) {
      return `${uiName}（到達経路なし）`;
    }
    return `${uiName}（${info.km.toFixed(1)} km / 約¥${info.fare.toLocaleString()}）`;
  }

  function updateStationSheetReachInfo(stId) {
    const container = document.getElementById('sheet-reach-info');
    if (!container) return;
    if (!stId || !isReachMapActive() || !REACH_STATE.currentResult) {
      container.style.display = 'none';
      return;
    }
    const originSt = STATIONS[REACH_STATE.originId];
    const originName = originSt ? getStationUiName(originSt) : REACH_STATE.originId;
    const originEl = document.getElementById('sheet-reach-origin');
    const kmEl = document.getElementById('sheet-reach-km');
    const fareEl = document.getElementById('sheet-reach-fare');

    if (stId === REACH_STATE.originId) {
      if (originEl) originEl.textContent = `基準駅に設定中（${originName}）`;
      if (kmEl) kmEl.textContent = '0.0 km';
      if (fareEl) fareEl.textContent = '¥0';
    } else {
      const info = REACH_STATE.currentResult.stations.get(stId);
      if (originEl) originEl.textContent = `${originName} からの到達情報`;
      if (info) {
        if (kmEl) kmEl.textContent = `${info.km.toFixed(1)} km`;
        if (fareEl) fareEl.textContent = `概算片道 約¥${info.fare.toLocaleString()}`;
      } else {
        if (kmEl) kmEl.textContent = '到達経路なし';
        if (fareEl) fareEl.textContent = '';
      }
    }
    container.style.display = 'flex';
  }

  const REACH_LINE_HIGHLIGHT_LAYER_IDS = [
    'reach-lines-conventional',
    'reach-lines-shinkansen',
    'reach-lines-shinkansen-dash'
  ];
  const REACH_BASE_LAYER_IDS = [
    'reach-stations-base',
    'reach-lines-base-conventional',
    'reach-lines-base-shinkansen'
  ];
  const REACH_ALL_LINE_LAYER_IDS = [
    'reach-lines-unreach',
    'reach-lines-base-conventional',
    'reach-lines-base-shinkansen',
    'reach-lines-conventional',
    'reach-lines-shinkansen',
    'reach-lines-shinkansen-dash'
  ];

  function updateReachBaseLayersVisibility(force = false) {
    if (!map) return;
    const vis = (REACH_STATE.filterType !== 'all') ? 'visible' : 'none';
    if (!force && lastReachBaseLayersVisible === vis) return;
    lastReachBaseLayersVisible = vis;
    REACH_BASE_LAYER_IDS.forEach(id => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
    });
  }

  function applyReachBackgroundStyle() {
    if (!map) return;
    try {
      ['conventional-lines', 'shinkansen-lines-casing', 'shinkansen-lines-dash'].forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      });
      if (map.getLayer('line-labels')) {
        map.setPaintProperty('line-labels', 'text-opacity', 0.48);
      }
      [...TRANSFER_CONNECTOR_LAYERS, ...STATION_DOT_LAYERS].forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      });
      STATION_COLLIDER_LAYERS.forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      });
      ['reach-lines-unreach', ...REACH_LINE_HIGHLIGHT_LAYER_IDS].forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
      });
      if (map.getLayer('reach-stations-circle')) {
        map.setLayoutProperty('reach-stations-circle', 'visibility', 'visible');
      }
      if (map.getLayer('reach-origin-circle')) {
        map.setLayoutProperty('reach-origin-circle', 'visibility', 'visible');
      }
      updateReachBaseLayersVisibility(true);
    } catch (e) {}
  }

  function buildReachColorExpression(isFare) {
    const prop = isFare ? 'fare' : 'km';
    const bins = isFare ? REACH_FARE_BINS : REACH_DISTANCE_BINS;
    return [
      'case',
      ['!', ['get', 'reachable']], '#cbd5e1',
      ['<=', ['get', prop], bins[0].max], ['interpolate', ['linear'], ['get', prop], 0, bins[0].colorStart, bins[0].max, bins[0].colorEnd],
      ['<=', ['get', prop], bins[1].max], ['interpolate', ['linear'], ['get', prop], bins[1].min, bins[1].colorStart, bins[1].max, bins[1].colorEnd],
      ['<=', ['get', prop], bins[2].max], ['interpolate', ['linear'], ['get', prop], bins[2].min, bins[2].colorStart, bins[2].max, bins[2].colorEnd],
      ['<=', ['get', prop], bins[3].max], ['interpolate', ['linear'], ['get', prop], bins[3].min, bins[3].colorStart, bins[3].max, bins[3].colorEnd],
      ['<=', ['get', prop], bins[4].max], ['interpolate', ['linear'], ['get', prop], bins[4].min, bins[4].colorStart, bins[4].max, bins[4].colorEnd],
      ['interpolate', ['linear'], ['get', prop], bins[5].min, bins[5].colorStart, bins[5].capMax, bins[5].colorEnd]
    ];
  }

  function buildReachFilterRangeCond(isLine = false) {
    const isFare = (REACH_STATE.mode === 'fare');
    const prop = isFare ? 'fare' : 'km';
    const bins = isFare ? REACH_FARE_BINS : REACH_DISTANCE_BINS;

    if (isFare && REACH_STATE.filterType === 'exact' && typeof REACH_STATE.filterExactFare === 'number') {
      return isLine
        ? ['<=', ['get', 'fare'], REACH_STATE.filterExactFare]
        : ['==', ['get', 'fare'], REACH_STATE.filterExactFare];
    }
    if (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number') {
      return ['<=', ['get', prop], REACH_STATE.filterMaxValue];
    }
    if (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx >= 0 && REACH_STATE.filterBinIdx < bins.length) {
      const bin = bins[REACH_STATE.filterBinIdx];
      if (REACH_STATE.filterBinIdx === 0) {
        return ['<=', ['get', prop], bin.max];
      }
      if (bin.max === Infinity) {
        return ['>', ['get', prop], bin.min];
      }
      return ['all', ['>', ['get', prop], bin.min], ['<=', ['get', prop], bin.max]];
    }
    return null;
  }

  function updateReachLayerColors() {
    if (!map) return;
    const isFare = (REACH_STATE.mode === 'fare');
    const colorExpr = buildReachColorExpression(isFare);

    if (map.getLayer('reach-stations-circle')) {
      map.setPaintProperty('reach-stations-circle', 'circle-color', colorExpr);
    }
    if (map.getLayer('reach-lines-conventional')) {
      map.setPaintProperty('reach-lines-conventional', 'line-color', colorExpr);
    }
    if (map.getLayer('reach-lines-shinkansen')) {
      map.setPaintProperty('reach-lines-shinkansen', 'line-color', colorExpr);
    }
  }

  function updateReachStationFilter() {
    if (!map) return;
    updateReachBaseLayersVisibility(false);
    const cond = buildReachFilterRangeCond(false);
    const stationFilter = cond ? ['all', ['==', ['get', 'reachable'], true], cond] : null;
    if (map.getLayer('reach-stations-circle')) {
      map.setFilter('reach-stations-circle', stationFilter);
    }
  }

  function updateReachLineFilter() {
    if (!map) return;
    const cond = buildReachFilterRangeCond(true);
    const convFilter = cond
      ? ['all', ['==', ['get', 'reachable'], true], ['!=', ['get', 'isShinkansen'], true], cond]
      : ['all', ['==', ['get', 'reachable'], true], ['!=', ['get', 'isShinkansen'], true]];
    const shinkFilter = cond
      ? ['all', ['==', ['get', 'reachable'], true], ['==', ['get', 'isShinkansen'], true], cond]
      : ['all', ['==', ['get', 'reachable'], true], ['==', ['get', 'isShinkansen'], true]];

    if (map.getLayer('reach-lines-conventional')) {
      map.setFilter('reach-lines-conventional', convFilter);
    }
    if (map.getLayer('reach-lines-shinkansen')) {
      map.setFilter('reach-lines-shinkansen', shinkFilter);
    }
    if (map.getLayer('reach-lines-shinkansen-dash')) {
      map.setFilter('reach-lines-shinkansen-dash', shinkFilter);
    }
  }

  function updateReachFiltersImmediate() {
    updateReachStationFilter();
    updateReachLineFilter();
  }

  function updateReachLayerPaint() {
    updateReachLayerColors();
    updateReachFiltersImmediate();
  }

  function renderReachabilityOnMap() {
    if (!map || !REACH_STATE.originId || !REACH_STATE.currentResult) return;

    const stationsSource = map.getSource('reach-stations-source');
    const originSource = map.getSource('reach-origin-source');
    const linesSource = map.getSource('reach-lines-source');
    if (!stationsSource || !originSource) return;

    const resultMap = REACH_STATE.currentResult.stations;
    const features = [];
    for (const id in STATIONS) {
      const st = STATIONS[id];
      if (!st || typeof st.lng !== 'number' || typeof st.lat !== 'number') continue;
      if (id === REACH_STATE.originId) continue;

      const info = resultMap.get(id);
      const isMajor = isMajorStation(st);
      const isMega = TIER1_MEGA_HUBS.has(id) || TIER1_STATION_NAMES.has(st.name);

      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat]
        },
        properties: {
          id,
          name: getStationUiName(st),
          km: info ? info.km : -1,
          fare: info ? info.fare : -1,
          reachable: !!info,
          isMajor,
          isMega
        }
      });
    }

    stationsSource.setData({
      type: 'FeatureCollection',
      features
    });

    if (linesSource) {
      const templates = getReachLineTemplates();
      const useShinkansen = !!REACH_STATE.useShinkansen;
      const lineFeatures = [];
      for (let i = 0; i < templates.length; i++) {
        const tpl = templates[i];
        let reachable = false;
        let km = -1;
        let fare = -1;
        if (!tpl.isShinkansen || useShinkansen) {
          const infoU = resultMap.get(tpl.u);
          const infoV = resultMap.get(tpl.v);
          if (infoU && infoV) {
            reachable = true;
            km = Math.round((infoU.km * (1 - tpl.tMid) + infoV.km * tpl.tMid) * 10) / 10;
            fare = Math.round(infoU.fare * (1 - tpl.tMid) + infoV.fare * tpl.tMid);
          }
        }
        lineFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: tpl.coords
          },
          properties: {
            isShinkansen: tpl.isShinkansen,
            reachable,
            km,
            fare
          }
        });
      }
      linesSource.setData({
        type: 'FeatureCollection',
        features: lineFeatures
      });
    }

    const originSt = STATIONS[REACH_STATE.originId];
    const originFeatures = [];
    if (originSt) {
      originFeatures.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [originSt.lng, originSt.lat]
        },
        properties: {
          id: originSt.id,
          name: getStationUiName(originSt)
        }
      });
    }
    originSource.setData({
      type: 'FeatureCollection',
      features: originFeatures
    });

    updateReachLayerPaint();
    applyReachBackgroundStyle();
  }

  function getReachDistanceFrontierStations(limitKm) {
    if (!REACH_STATE.currentResult || typeof limitKm !== 'number') return [];
    const resultMap = REACH_STATE.currentResult.stations;
    const useShinkansen = !!REACH_STATE.useShinkansen;
    const lineLists = getLineUniqueStationLists();
    const bySt = new Map();

    for (let i = 0; i < lineLists.length; i++) {
      const entryLine = lineLists[i];
      if (!useShinkansen && entryLine.isShinkansen) continue;
      const stIds = entryLine.stationIds;
      const line = entryLine.line;
      let maxUnder = -1;
      let bestId = null;
      let hasOver = false;

      for (let j = 0; j < stIds.length; j++) {
        const id = stIds[j];
        const info = resultMap.get(id);
        if (!info) continue;
        if (info.km <= limitKm) {
          if (info.km > maxUnder) {
            maxUnder = info.km;
            bestId = id;
          }
        } else {
          hasOver = true;
        }
      }

      if (bestId && maxUnder > 0) {
        const bestSt = STATIONS[bestId];
        const isDeadEndTerminal = !!(bestSt && Array.isArray(bestSt.lines) && bestSt.lines.length === 1 && maxUnder >= limitKm * 0.8);
        if (hasOver || isDeadEndTerminal) {
          let entry = bySt.get(bestId);
          if (!entry) {
            const info = resultMap.get(bestId);
            entry = {
              id: bestId,
              st: bestSt,
              km: maxUnder,
              fare: info ? info.fare : 0,
              lineColor: line.color || '#4f46e5',
              lineNames: []
            };
            bySt.set(bestId, entry);
          }
          if (!entry.lineNames.includes(line.name)) {
            entry.lineNames.push(line.name);
          }
        }
      }
    }

    if (bySt.size === 0 && limitKm > 0) {
      const top = [];
      for (const [id, info] of resultMap.entries()) {
        if (id === REACH_STATE.originId || info.km <= 0 || info.km > limitKm) continue;
        const st = STATIONS[id];
        if (!st) continue;
        top.push({ id, st, km: info.km, fare: info.fare, lineColor: '#4f46e5', lineNames: [] });
      }
      top.sort((a, b) => b.km - a.km);
      return top.slice(0, 12);
    }

    return Array.from(bySt.values()).sort((a, b) => b.km - a.km);
  }

  function getReachExactFareStations(targetFare) {
    if (!REACH_STATE.currentResult || typeof targetFare !== 'number' || !REACH_STATE.fareStationsIndex) return [];
    return REACH_STATE.fareStationsIndex.get(targetFare) || [];
  }

  function updateReachMatchedOverlayAndList() {
    const matchedSection = document.getElementById('reach-matched-section');
    const matchedTitle = document.getElementById('reach-matched-title');
    const matchedCount = document.getElementById('reach-matched-count');
    const matchedList = document.getElementById('reach-matched-list');

    const focusSource = map && map.getSource('reach-focus-source');
    const hideAll = () => {
      if (focusSource) {
        focusSource.setData({ type: 'FeatureCollection', features: [] });
      }
      if (map) {
        if (map.getLayer('reach-focus-ring')) map.setLayoutProperty('reach-focus-ring', 'visibility', 'none');
        if (map.getLayer('reach-focus-label')) map.setLayoutProperty('reach-focus-label', 'visibility', 'none');
      }
      if (matchedSection) matchedSection.style.display = 'none';
    };

    if (!REACH_STATE.isOpen || !REACH_STATE.originId || !REACH_STATE.currentResult) {
      hideAll();
      return;
    }

    const isFare = (REACH_STATE.mode === 'fare');
    let items = [];
    let modeKind = null; // 'frontier' | 'exact-fare'

    if (!isFare && REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number') {
      modeKind = 'frontier';
      items = getReachDistanceFrontierStations(REACH_STATE.filterMaxValue);
    } else if (isFare && REACH_STATE.filterType === 'exact' && typeof REACH_STATE.filterExactFare === 'number') {
      modeKind = 'exact-fare';
      items = getReachExactFareStations(REACH_STATE.filterExactFare);
    } else {
      hideAll();
      return;
    }

    // 地図ハイライト & ラベル更新
    if (focusSource && map) {
      const features = items.map((item, idx) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [item.st.lng, item.st.lat]
        },
        properties: {
          id: item.id,
          name: getStationUiName(item.st),
          label: modeKind === 'frontier'
            ? `${getStationUiName(item.st)} (${item.km.toFixed(1)}km)`
            : getStationUiName(item.st),
          sortKey: idx
        }
      }));
      focusSource.setData({
        type: 'FeatureCollection',
        features
      });
      if (map.getLayer('reach-focus-ring')) map.setLayoutProperty('reach-focus-ring', 'visibility', 'visible');
      if (map.getLayer('reach-focus-label')) map.setLayoutProperty('reach-focus-label', 'visibility', 'visible');
    }

    // パネル内リスト更新
    if (matchedSection && matchedTitle && matchedCount && matchedList) {
      matchedTitle.textContent = modeKind === 'frontier'
        ? '各路線の最遠到達駅'
        : `¥${REACH_STATE.filterExactFare.toLocaleString()} の駅`;
      matchedCount.textContent = `${items.length}駅`;
      matchedList.innerHTML = '';

      if (items.length === 0) {
        matchedList.innerHTML = '<div class="reach-matched-empty">該当する駅がありません</div>';
      } else {
        const frag = document.createDocumentFragment();
        const limitCount = Math.min(items.length, 200);
        for (let i = 0; i < limitCount; i++) {
          const item = items[i];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'reach-matched-item';
          btn.setAttribute('data-st-id', item.id);
          const stName = getStationUiName(item.st);
          const lineLabel = item.lineNames && item.lineNames.length > 0 ? item.lineNames.slice(0, 2).join('・') : (item.st.pref || '');
          const rightVal = `${item.km.toFixed(1)} km`;
          btn.innerHTML = `
            <span class="reach-matched-main">
              <span class="reach-matched-line-dot" style="background:${escapeHtml(item.lineColor)};"></span>
              <span class="reach-matched-name">${escapeHtml(stName)}</span>
              <span class="reach-matched-sub">${escapeHtml(lineLabel)}</span>
            </span>
            <span class="reach-matched-val">${escapeHtml(rightVal)}</span>
          `;
          frag.appendChild(btn);
        }
        if (items.length > limitCount) {
          const more = document.createElement('div');
          more.className = 'reach-matched-empty';
          more.textContent = `他 ${items.length - limitCount} 駅（地図上には全駅表示）`;
          frag.appendChild(more);
        }
        matchedList.appendChild(frag);
      }
      matchedSection.style.display = 'flex';
    }
  }

  function prepareReachSliderBounds() {
    if (!REACH_STATE.currentResult) {
      REACH_STATE.maxReachKm = 1000;
      REACH_STATE.fareSteps = [];
      REACH_STATE.fareStationsIndex = new Map();
      return;
    }
    let maxKm = 0;
    const fareIndex = new Map();
    const lineMap = getReachLineLookupMap();

    for (const [id, info] of REACH_STATE.currentResult.stations.entries()) {
      if (id === REACH_STATE.originId) continue;
      if (info.km > maxKm) maxKm = info.km;
      if (info.fare > 0) {
        const st = STATIONS[id];
        if (!st) continue;
        let bucket = fareIndex.get(info.fare);
        if (!bucket) {
          bucket = [];
          fareIndex.set(info.fare, bucket);
        }
        const lineId = st.lines && st.lines[0];
        const lineObj = lineId ? lineMap.get(lineId) : null;
        bucket.push({
          id,
          st,
          km: info.km,
          fare: info.fare,
          isMajor: isMajorStation(st),
          lineColor: (lineObj && lineObj.color) || '#4f46e5',
          lineNames: lineObj ? [lineObj.name] : []
        });
      }
    }

    for (const bucket of fareIndex.values()) {
      bucket.sort((a, b) => {
        if (a.isMajor !== b.isMajor) return a.isMajor ? -1 : 1;
        return a.km - b.km;
      });
    }

    REACH_STATE.maxReachKm = Math.max(10, Math.ceil(maxKm));
    REACH_STATE.fareStationsIndex = fareIndex;
    REACH_STATE.fareSteps = Array.from(fareIndex.keys()).sort((a, b) => a - b);

    if (REACH_STATE.mode === 'fare' && REACH_STATE.filterType === 'exact') {
      if (REACH_STATE.fareSteps.length === 0) {
        REACH_STATE.filterType = 'all';
        REACH_STATE.filterExactFare = null;
        REACH_STATE.filterSliderIdx = -1;
      } else {
        let idx = REACH_STATE.fareSteps.indexOf(REACH_STATE.filterExactFare);
        if (idx < 0) {
          idx = REACH_STATE.fareSteps.findIndex(f => f >= REACH_STATE.filterExactFare);
          if (idx < 0) idx = REACH_STATE.fareSteps.length - 1;
        }
        REACH_STATE.filterSliderIdx = idx;
        REACH_STATE.filterExactFare = REACH_STATE.fareSteps[idx];
      }
    }
  }

  function syncReachSliderTextAndButtonsOnly() {
    const valueEl = document.getElementById('reach-slider-value');
    const compactValueEl = document.getElementById('reach-compact-value');
    const prevBtn = document.getElementById('btn-reach-slider-prev');
    const nextBtn = document.getElementById('btn-reach-slider-next');
    if (!valueEl && !compactValueEl) return;

    const setValueText = (txt) => {
      if (valueEl) valueEl.textContent = txt;
      if (compactValueEl) compactValueEl.textContent = txt;
    };

    const hasOrigin = !!(REACH_STATE.originId && REACH_STATE.currentResult);
    const isFare = (REACH_STATE.mode === 'fare');
    if (!isFare) {
      const maxKm = REACH_STATE.maxReachKm || 1000;
      if (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number') {
        const clamped = Math.max(1, Math.min(maxKm, Math.round(REACH_STATE.filterMaxValue)));
        setValueText(`〜${clamped} km`);
        if (prevBtn) prevBtn.disabled = !hasOrigin || clamped <= 1;
        if (nextBtn) nextBtn.disabled = !hasOrigin || clamped >= maxKm;
      } else if (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx >= 0 && REACH_DISTANCE_BINS[REACH_STATE.filterBinIdx]) {
        setValueText(REACH_DISTANCE_BINS[REACH_STATE.filterBinIdx].label);
        if (prevBtn) prevBtn.disabled = !hasOrigin;
        if (nextBtn) nextBtn.disabled = !hasOrigin;
      } else {
        setValueText('すべて');
        if (prevBtn) prevBtn.disabled = !hasOrigin;
        if (nextBtn) nextBtn.disabled = !hasOrigin;
      }
    } else {
      const steps = REACH_STATE.fareSteps || [];
      const maxIdx = Math.max(0, steps.length - 1);
      if (REACH_STATE.filterType === 'exact' && typeof REACH_STATE.filterExactFare === 'number' && steps.length > 0) {
        const idx = Math.max(0, Math.min(maxIdx, REACH_STATE.filterSliderIdx >= 0 ? REACH_STATE.filterSliderIdx : 0));
        setValueText(`¥${steps[idx].toLocaleString()}`);
        if (prevBtn) prevBtn.disabled = (idx <= 0);
        if (nextBtn) nextBtn.disabled = (idx >= maxIdx);
      } else if (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number') {
        setValueText(`〜¥${REACH_STATE.filterMaxValue.toLocaleString()}`);
        if (prevBtn) prevBtn.disabled = !hasOrigin || steps.length === 0;
        if (nextBtn) nextBtn.disabled = !hasOrigin || steps.length === 0;
      } else if (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx >= 0 && REACH_FARE_BINS[REACH_STATE.filterBinIdx]) {
        setValueText(REACH_FARE_BINS[REACH_STATE.filterBinIdx].label);
        if (prevBtn) prevBtn.disabled = !hasOrigin || steps.length === 0;
        if (nextBtn) nextBtn.disabled = !hasOrigin || steps.length === 0;
      } else {
        setValueText('すべて');
        if (prevBtn) prevBtn.disabled = !hasOrigin || steps.length === 0;
        if (nextBtn) nextBtn.disabled = !hasOrigin || steps.length === 0;
      }
    }
  }

  function syncReachSliderUI() {
    const box = document.getElementById('reach-slider-box');
    const slider = document.getElementById('reach-range-slider');
    if (!slider) return;

    const hasOrigin = !!(REACH_STATE.originId && REACH_STATE.currentResult);
    if (box) box.style.display = hasOrigin ? 'flex' : 'none';

    const isFare = (REACH_STATE.mode === 'fare');
    if (!isFare) {
      const maxKm = REACH_STATE.maxReachKm || 1000;
      slider.min = '1';
      slider.max = String(maxKm);
      slider.step = '1';
      if (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number') {
        const clamped = Math.max(1, Math.min(maxKm, Math.round(REACH_STATE.filterMaxValue)));
        slider.value = String(clamped);
      } else {
        slider.value = String(maxKm);
      }
    } else {
      const steps = REACH_STATE.fareSteps || [];
      const maxIdx = Math.max(0, steps.length - 1);
      slider.min = '0';
      slider.max = String(maxIdx);
      slider.step = '1';
      if (REACH_STATE.filterType === 'exact' && typeof REACH_STATE.filterExactFare === 'number' && steps.length > 0) {
        const idx = Math.max(0, Math.min(maxIdx, REACH_STATE.filterSliderIdx >= 0 ? REACH_STATE.filterSliderIdx : 0));
        slider.value = String(idx);
      } else {
        slider.value = String(maxIdx);
      }
    }
    syncReachSliderTextAndButtonsOnly();
  }

  function clearReachabilityMap(options = {}) {
    cancelReachSliderPending();
    lastReachBaseLayersVisible = null;
    if (options.resetOrigin) {
      REACH_STATE.isMobileCompact = false;
      REACH_STATE.originId = null;
      REACH_STATE.currentResult = null;
      REACH_STATE.fareSteps = [];
      REACH_STATE.fareStationsIndex = new Map();
      REACH_STATE.filterType = 'all';
      REACH_STATE.filterMaxValue = null;
      REACH_STATE.filterBinIdx = -1;
      REACH_STATE.filterExactFare = null;
      REACH_STATE.filterSliderIdx = -1;
      const originInput = document.getElementById('reach-origin-input');
      if (originInput) clearStationInputValue(originInput);
      const originClearBtn = document.getElementById('btn-reach-origin-clear');
      if (originClearBtn) originClearBtn.style.display = 'none';
      const metaEl = document.getElementById('reach-calc-meta');
      if (metaEl) metaEl.style.display = 'none';
    }

    if (map) {
      const stationsSource = map.getSource('reach-stations-source');
      if (stationsSource) {
        stationsSource.setData({ type: 'FeatureCollection', features: [] });
      }
      const originSource = map.getSource('reach-origin-source');
      if (originSource) {
        originSource.setData({ type: 'FeatureCollection', features: [] });
      }
      const linesSource = map.getSource('reach-lines-source');
      if (linesSource) {
        linesSource.setData({ type: 'FeatureCollection', features: [] });
      }
      const focusSource = map.getSource('reach-focus-source');
      if (focusSource) {
        focusSource.setData({ type: 'FeatureCollection', features: [] });
      }
      REACH_ALL_LINE_LAYER_IDS.forEach(id => {
        if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
      });
      if (map.getLayer('reach-stations-base')) {
        map.setLayoutProperty('reach-stations-base', 'visibility', 'none');
      }
      if (map.getLayer('reach-stations-circle')) {
        map.setLayoutProperty('reach-stations-circle', 'visibility', 'none');
      }
      if (map.getLayer('reach-focus-ring')) {
        map.setLayoutProperty('reach-focus-ring', 'visibility', 'none');
      }
      if (map.getLayer('reach-focus-label')) {
        map.setLayoutProperty('reach-focus-label', 'visibility', 'none');
      }
      if (map.getLayer('reach-origin-circle')) {
        map.setLayoutProperty('reach-origin-circle', 'visibility', 'none');
      }
    }

    syncReachSliderUI();
    const matchedSection = document.getElementById('reach-matched-section');
    if (matchedSection) matchedSection.style.display = 'none';
    syncReachCompactUI();

    if (!isRouteHighlighted()) {
      resetAllMapStyles();
    }
    if (STATE.selectedStationId) {
      updateStationSheetReachInfo(STATE.selectedStationId);
    } else {
      updateStationSheetReachInfo(null);
    }
  }

  function computeAndRenderReachability(options = {}) {
    if (!REACH_STATE.originId || !window.JR_ROUTE_ENGINE || typeof window.JR_ROUTE_ENGINE.computeStationReachability !== 'function') {
      return;
    }
    if (!ROUTE_ENGINE_GRAPH) {
      ROUTE_ENGINE_GRAPH = window.JR_ROUTE_ENGINE.buildGraph(STATIONS, LINES);
    }
    const cacheKey = `${REACH_STATE.originId}__${REACH_STATE.useShinkansen ? 1 : 0}`;
    let result = REACH_STATE.cache.get(cacheKey);
    if (!result) {
      result = window.JR_ROUTE_ENGINE.computeStationReachability(ROUTE_ENGINE_GRAPH, REACH_STATE.originId, {
        useShinkansen: REACH_STATE.useShinkansen,
        stations: STATIONS,
        fareEngine: window.JR_FARE_ENGINE,
        fareRulesData: window.JR_FARE_RULES_DATA
      });
      REACH_STATE.cache.set(cacheKey, result);
    }
    REACH_STATE.currentResult = result;
    prepareReachSliderBounds();

    const metaEl = document.getElementById('reach-calc-meta');
    if (metaEl) {
      metaEl.textContent = `到達 ${result.reachableCount.toLocaleString()}駅 (${result.elapsedMs}ms)`;
      metaEl.style.display = 'inline';
    }

    if (REACH_STATE.isOpen) {
      renderReachabilityOnMap();
      renderReachLegendAndFilters();
      updateReachMatchedOverlayAndList();
    }
    syncReachCompactUI();
    if (STATE.selectedStationId) {
      updateStationSheetReachInfo(STATE.selectedStationId);
    }

    if (options.pan && map && STATIONS[REACH_STATE.originId]) {
      const originSt = STATIONS[REACH_STATE.originId];
      map.easeTo({
        center: [originSt.lng, originSt.lat],
        duration: 500
      });
    }
  }

  function syncReachCompactUI() {
    const panel = document.getElementById('reach-panel');
    if (!panel) return;
    const isMobile = window.innerWidth <= 768;
    if (!isMobile) {
      panel.style.transform = '';
      panel.style.transition = '';
    }
    const hasOrigin = !!(REACH_STATE.originId && REACH_STATE.currentResult);
    const isCompact = !!(isMobile && REACH_STATE.isOpen && hasOrigin && REACH_STATE.isMobileCompact);
    panel.classList.toggle('is-compact', isCompact);

    const originEl = document.getElementById('reach-compact-origin');
    if (originEl) {
      const originSt = REACH_STATE.originId ? STATIONS[REACH_STATE.originId] : null;
      originEl.textContent = originSt ? getStationUiName(originSt) : '';
    }

    const collapseBtn = document.getElementById('btn-reach-collapse');
    if (collapseBtn) {
      collapseBtn.style.display = (isMobile && hasOrigin && !isCompact) ? 'inline-flex' : 'none';
    }

    const nextMode = (REACH_STATE.mode === 'fare') ? 'fare' : 'distance';
    document.querySelectorAll('.reach-mode-btn, .reach-compact-mode-btn').forEach(btn => {
      const active = (btn.getAttribute('data-mode') === nextMode);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function setReachMobileCompact(compact) {
    REACH_STATE.isMobileCompact = !!compact;
    syncReachCompactUI();
  }

  function setReachOriginStation(stOrId, options = {}) {
    const st = typeof stOrId === 'string' ? STATIONS[stOrId] : stOrId;
    if (!st) return;
    REACH_STATE.originId = st.id;
    const originInput = document.getElementById('reach-origin-input');
    if (originInput) {
      setStationInputValue(originInput, st);
    }
    const originClearBtn = document.getElementById('btn-reach-origin-clear');
    if (originClearBtn) {
      originClearBtn.style.display = 'flex';
    }
    if (window.innerWidth <= 768 && options.autoCompact !== false) {
      REACH_STATE.isMobileCompact = true;
    }
    computeAndRenderReachability({ pan: options.pan !== false });
  }

  function syncReachFilterActiveStates() {
    const isFare = (REACH_STATE.mode === 'fare');
    const bins = isFare ? REACH_FARE_BINS : REACH_DISTANCE_BINS;

    const chipsContainer = document.getElementById('reach-filter-chips');
    if (chipsContainer) {
      const chips = chipsContainer.querySelectorAll('.reach-filter-chip');
      chips.forEach(chip => {
        const type = chip.getAttribute('data-filter-type');
        if (type === 'all') {
          chip.classList.toggle('active', REACH_STATE.filterType === 'all');
        } else {
          const limit = Number(chip.getAttribute('data-limit'));
          const active = (REACH_STATE.filterType === 'max' && REACH_STATE.filterMaxValue === limit);
          chip.classList.toggle('active', active);
        }
      });
    }

    const legendContainer = document.getElementById('reach-legend-list');
    if (legendContainer) {
      const items = legendContainer.querySelectorAll('.reach-legend-item');
      items.forEach(item => {
        const idx = Number(item.getAttribute('data-bin-idx'));
        const bin = bins[idx];
        if (!bin) return;
        const isSelected = (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx === idx);
        const isDimmed = (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx !== idx) ||
                         (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number' && bin.min >= REACH_STATE.filterMaxValue) ||
                         (REACH_STATE.filterType === 'exact' && typeof REACH_STATE.filterExactFare === 'number' && !(REACH_STATE.filterExactFare > bin.min && REACH_STATE.filterExactFare <= bin.max) && !(idx === 0 && REACH_STATE.filterExactFare <= bin.max));
        item.classList.toggle('active', isSelected);
        item.classList.toggle('dimmed', isDimmed);
      });
    }

    const fareNote = document.getElementById('reach-fare-note');
    if (fareNote) {
      fareNote.style.display = isFare ? 'block' : 'none';
    }
    syncReachSliderUI();
  }

  function renderReachLegendAndFilters(forceRebuild = false) {
    const isFare = (REACH_STATE.mode === 'fare');
    const modeKey = isFare ? 'fare' : 'distance';
    const bins = isFare ? REACH_FARE_BINS : REACH_DISTANCE_BINS;

    const chipsContainer = document.getElementById('reach-filter-chips');
    const legendContainer = document.getElementById('reach-legend-list');
    const alreadyBuilt = !forceRebuild &&
      chipsContainer && chipsContainer.dataset.renderedMode === modeKey && chipsContainer.children.length > 0 &&
      legendContainer && legendContainer.dataset.renderedMode === modeKey && legendContainer.children.length > 0;

    if (alreadyBuilt) {
      syncReachFilterActiveStates();
      return;
    }

    if (chipsContainer) {
      chipsContainer.innerHTML = '';
      chipsContainer.dataset.renderedMode = modeKey;
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'reach-filter-chip';
      allBtn.setAttribute('data-filter-type', 'all');
      allBtn.textContent = 'すべて';
      allBtn.addEventListener('click', () => {
        cancelReachSliderPending();
        REACH_STATE.filterType = 'all';
        REACH_STATE.filterMaxValue = null;
        REACH_STATE.filterBinIdx = -1;
        REACH_STATE.filterExactFare = null;
        REACH_STATE.filterSliderIdx = -1;
        syncReachFilterActiveStates();
        updateReachFiltersImmediate();
        updateReachMatchedOverlayAndList();
      });
      chipsContainer.appendChild(allBtn);

      bins.forEach(bin => {
        if (!bin.chipLabel || bin.limit === null) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'reach-filter-chip';
        btn.setAttribute('data-filter-type', 'max');
        btn.setAttribute('data-limit', String(bin.limit));
        btn.textContent = bin.chipLabel;
        btn.addEventListener('click', () => {
          cancelReachSliderPending();
          const isActive = (REACH_STATE.filterType === 'max' && REACH_STATE.filterMaxValue === bin.limit);
          if (isActive) {
            REACH_STATE.filterType = 'all';
            REACH_STATE.filterMaxValue = null;
          } else {
            REACH_STATE.filterType = 'max';
            REACH_STATE.filterMaxValue = bin.limit;
          }
          REACH_STATE.filterBinIdx = -1;
          REACH_STATE.filterExactFare = null;
          REACH_STATE.filterSliderIdx = -1;
          syncReachFilterActiveStates();
          updateReachFiltersImmediate();
          updateReachMatchedOverlayAndList();
        });
        chipsContainer.appendChild(btn);
      });
    }

    if (legendContainer) {
      legendContainer.innerHTML = '';
      legendContainer.dataset.renderedMode = modeKey;
      bins.forEach((bin, idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'reach-legend-item';
        item.setAttribute('data-bin-idx', String(idx));
        item.innerHTML = `<span class="reach-legend-dot" style="background:linear-gradient(90deg, ${bin.colorStart}, ${bin.colorEnd});"></span><span class="reach-legend-label">${bin.label}</span>`;
        item.addEventListener('click', () => {
          cancelReachSliderPending();
          const isSelected = (REACH_STATE.filterType === 'bin' && REACH_STATE.filterBinIdx === idx);
          if (isSelected) {
            REACH_STATE.filterType = 'all';
            REACH_STATE.filterBinIdx = -1;
          } else {
            REACH_STATE.filterType = 'bin';
            REACH_STATE.filterBinIdx = idx;
          }
          REACH_STATE.filterMaxValue = null;
          REACH_STATE.filterExactFare = null;
          REACH_STATE.filterSliderIdx = -1;
          syncReachFilterActiveStates();
          updateReachFiltersImmediate();
          updateReachMatchedOverlayAndList();
        });
        legendContainer.appendChild(item);
      });
    }

    syncReachFilterActiveStates();
  }

  function setReachMode(mode) {
    cancelReachSliderPending();
    const nextMode = (mode === 'fare') ? 'fare' : 'distance';
    if (REACH_STATE.mode !== nextMode) {
      REACH_STATE.mode = nextMode;
      REACH_STATE.filterType = 'all';
      REACH_STATE.filterMaxValue = null;
      REACH_STATE.filterBinIdx = -1;
      REACH_STATE.filterExactFare = null;
      REACH_STATE.filterSliderIdx = -1;
    }
    document.querySelectorAll('.reach-mode-btn, .reach-compact-mode-btn').forEach(btn => {
      const active = (btn.getAttribute('data-mode') === nextMode);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderReachLegendAndFilters(true);
    updateReachLayerPaint();
    updateReachMatchedOverlayAndList();
  }

  function setReachMapPickMode(enabled) {
    REACH_STATE.mapPickMode = !!enabled;
    if (REACH_STATE.mapPickMode && ROUTE_STATE.mapPickMode) {
      setMapPickMode(false);
    }
    const chk = document.getElementById('chk-reach-map-pick');
    if (chk) chk.checked = REACH_STATE.mapPickMode;
    const mapEl = document.getElementById('map');
    if (mapEl) {
      if (REACH_STATE.mapPickMode) mapEl.classList.add('is-map-pick-mode');
      else if (!ROUTE_STATE.mapPickMode) mapEl.classList.remove('is-map-pick-mode');
    }
    const banner = document.getElementById('map-pick-banner');
    if (banner) {
      const txtEl = banner.querySelector('.map-pick-banner-text');
      if (REACH_STATE.mapPickMode) {
        if (txtEl) txtEl.textContent = '地図の駅をクリックして基準駅を変更中';
        banner.style.display = 'flex';
      } else if (!ROUTE_STATE.mapPickMode) {
        banner.style.display = 'none';
      }
    }
  }

  function toggleReachPanel(forceOpen) {
    const panel = document.getElementById('reach-panel');
    const toggleBtn = document.getElementById('btn-toggle-reach');
    if (!panel) return;

    if (forceOpen === undefined) {
      REACH_STATE.isOpen = !REACH_STATE.isOpen;
    } else {
      REACH_STATE.isOpen = !!forceOpen;
    }

    if (REACH_STATE.isOpen) {
      if (ROUTE_STATE.isOpen) {
        toggleRoutePanel(false);
      }
      if (isRouteHighlighted()) {
        ROUTE_STATE.cheapestPlanResult = null;
        ROUTE_STATE.lastResult = null;
        clearRouteMapLayers();
      }
      if (STATE.selectedLineId) {
        selectLine(null);
      }
      closeStationSheet({ skipRouteResume: true });
      panel.classList.remove('is-suspended');
      panel.style.display = 'flex';
      panel.style.transform = '';
      panel.style.transition = '';
      if (toggleBtn) toggleBtn.classList.add('active');

      renderReachLegendAndFilters();
      if (window.innerWidth <= 768) {
        REACH_STATE.isMobileCompact = !!REACH_STATE.originId;
      } else {
        REACH_STATE.isMobileCompact = false;
      }
      if (REACH_STATE.originId) {
        computeAndRenderReachability({ pan: false });
      } else {
        syncReachCompactUI();
        if (window.innerWidth > 768) {
          setTimeout(() => {
            const inp = document.getElementById('reach-origin-input');
            if (inp) inp.focus();
          }, 50);
        }
      }
    } else {
      setReachMapPickMode(false);
      panel.style.display = 'none';
      panel.classList.remove('is-suspended', 'is-compact');
      panel.style.transform = '';
      panel.style.transition = '';
      if (toggleBtn) toggleBtn.classList.remove('active');
      clearReachabilityMap({ resetOrigin: false });
    }
  }

  function initReachabilityUI() {
    const toggleBtn = document.getElementById('btn-toggle-reach');
    const closeBtn = document.getElementById('btn-close-reach');
    const closeCompactBtn = document.getElementById('btn-close-reach-compact');
    const expandBtn = document.getElementById('btn-reach-expand');
    const collapseBtn = document.getElementById('btn-reach-collapse');
    const clearBtn = document.getElementById('btn-clear-reach');
    const originInput = document.getElementById('reach-origin-input');
    const originSuggest = document.getElementById('reach-origin-suggest');
    const originClearBtn = document.getElementById('btn-reach-origin-clear');
    const shinkansenChk = document.getElementById('chk-reach-shinkansen');
    const mapPickChk = document.getElementById('chk-reach-map-pick');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        toggleReachPanel();
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        toggleReachPanel(false);
      });
    }
    if (closeCompactBtn) {
      closeCompactBtn.addEventListener('click', () => {
        toggleReachPanel(false);
      });
    }
    if (expandBtn) {
      expandBtn.addEventListener('click', () => {
        setReachMobileCompact(false);
      });
    }
    if (collapseBtn) {
      collapseBtn.addEventListener('click', () => {
        setReachMobileCompact(true);
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        setReachMapPickMode(false);
        clearReachabilityMap({ resetOrigin: true });
        syncReachFilterActiveStates();
      });
    }

    const matchedListEl = document.getElementById('reach-matched-list');
    if (matchedListEl) {
      matchedListEl.addEventListener('click', (e) => {
        const itemBtn = e.target && e.target.closest ? e.target.closest('.reach-matched-item') : null;
        if (!itemBtn) return;
        const stId = itemBtn.getAttribute('data-st-id');
        if (!stId) return;
        const st = STATIONS[stId];
        if (map && st) {
          map.flyTo({
            center: [st.lng, st.lat],
            zoom: Math.max(map.getZoom(), 11.0),
            duration: 500
          });
        }
        selectStation(stId, false);
      });
    }

    if (originInput) {
      attachStationGhostOverlay(originInput);
      originInput.addEventListener('input', () => {
        if (originClearBtn) {
          originClearBtn.style.display = originInput.value.trim() ? 'flex' : 'none';
        }
      });
    }
    if (originClearBtn && originInput) {
      originClearBtn.addEventListener('click', () => {
        clearStationInputValue(originInput);
        originClearBtn.style.display = 'none';
        clearReachabilityMap({ resetOrigin: true });
        originInput.focus();
      });
    }
    if (originInput && originSuggest) {
      setupStationSuggest(originInput, originSuggest, (st) => {
        setReachOriginStation(st, { pan: true });
        if (originClearBtn) originClearBtn.style.display = 'flex';
      }, null, { skipRouteMark: true });
    }

    document.querySelectorAll('.reach-mode-btn, .reach-compact-mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        setReachMode(btn.getAttribute('data-mode'));
      });
    });

    if (shinkansenChk) {
      shinkansenChk.addEventListener('change', (e) => {
        REACH_STATE.useShinkansen = !!e.target.checked;
        if (REACH_STATE.originId) {
          computeAndRenderReachability({ pan: false });
        }
      });
    }

    if (mapPickChk) {
      mapPickChk.addEventListener('change', (e) => {
        setReachMapPickMode(e.target.checked);
      });
    }

    const rangeSlider = document.getElementById('reach-range-slider');
    const sliderPrevBtn = document.getElementById('btn-reach-slider-prev');
    const sliderNextBtn = document.getElementById('btn-reach-slider-next');

    const updateReachStateFromSliderRaw = (rawVal) => {
      if (!REACH_STATE.currentResult) return false;
      if (REACH_STATE.mode === 'fare') {
        const steps = REACH_STATE.fareSteps || [];
        if (steps.length === 0) return false;
        const idx = Math.max(0, Math.min(steps.length - 1, Math.round(rawVal)));
        REACH_STATE.filterType = 'exact';
        REACH_STATE.filterSliderIdx = idx;
        REACH_STATE.filterExactFare = steps[idx];
        REACH_STATE.filterMaxValue = null;
        REACH_STATE.filterBinIdx = -1;
      } else {
        const maxKm = REACH_STATE.maxReachKm || 1000;
        const kmVal = Math.max(1, Math.min(maxKm, Math.round(rawVal)));
        REACH_STATE.filterType = 'max';
        REACH_STATE.filterMaxValue = kmVal;
        REACH_STATE.filterExactFare = null;
        REACH_STATE.filterSliderIdx = -1;
        REACH_STATE.filterBinIdx = -1;
      }
      return true;
    };

    const flushSliderHeavySync = () => {
      if (reachSliderDebounceTimer) {
        clearTimeout(reachSliderDebounceTimer);
        reachSliderDebounceTimer = null;
      }
      syncReachFilterActiveStates();
      updateReachMatchedOverlayAndList();
    };

    const applySliderImmediate = (rawVal) => {
      cancelReachSliderPending();
      if (!updateReachStateFromSliderRaw(rawVal)) return;
      syncReachFilterActiveStates();
      updateReachFiltersImmediate();
      updateReachMatchedOverlayAndList();
    };

    if (rangeSlider) {
      rangeSlider.addEventListener('input', (e) => {
        if (!updateReachStateFromSliderRaw(Number(e.target.value))) return;
        syncReachSliderTextAndButtonsOnly();
        if (!reachStationRafId) {
          reachStationRafId = requestAnimationFrame(() => {
            reachStationRafId = 0;
            updateReachStationFilter();
          });
        }
        if (reachLineDebounceTimer) clearTimeout(reachLineDebounceTimer);
        reachLineDebounceTimer = setTimeout(() => {
          reachLineDebounceTimer = null;
          updateReachLineFilter();
        }, 60);
        if (reachSliderDebounceTimer) clearTimeout(reachSliderDebounceTimer);
        reachSliderDebounceTimer = setTimeout(flushSliderHeavySync, 100);
      });

      rangeSlider.addEventListener('change', (e) => {
        if (!updateReachStateFromSliderRaw(Number(e.target.value))) return;
        cancelReachSliderPending();
        syncReachSliderTextAndButtonsOnly();
        updateReachFiltersImmediate();
        flushSliderHeavySync();
      });
    }
    if (sliderPrevBtn) {
      sliderPrevBtn.addEventListener('click', () => {
        if (!REACH_STATE.currentResult) return;
        if (REACH_STATE.mode === 'fare') {
          const steps = REACH_STATE.fareSteps || [];
          if (steps.length === 0) return;
          const curIdx = (REACH_STATE.filterType === 'exact' && REACH_STATE.filterSliderIdx >= 0)
            ? REACH_STATE.filterSliderIdx - 1
            : steps.length - 1;
          applySliderImmediate(Math.max(0, curIdx));
        } else {
          const maxKm = REACH_STATE.maxReachKm || 1000;
          const curKm = (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number')
            ? REACH_STATE.filterMaxValue - 1
            : Math.max(1, maxKm - 1);
          applySliderImmediate(Math.max(1, curKm));
        }
      });
    }
    if (sliderNextBtn) {
      sliderNextBtn.addEventListener('click', () => {
        if (!REACH_STATE.currentResult) return;
        if (REACH_STATE.mode === 'fare') {
          const steps = REACH_STATE.fareSteps || [];
          if (steps.length === 0) return;
          const curIdx = (REACH_STATE.filterType === 'exact' && REACH_STATE.filterSliderIdx >= 0)
            ? REACH_STATE.filterSliderIdx + 1
            : 0;
          applySliderImmediate(Math.min(steps.length - 1, curIdx));
        } else {
          const maxKm = REACH_STATE.maxReachKm || 1000;
          const curKm = (REACH_STATE.filterType === 'max' && typeof REACH_STATE.filterMaxValue === 'number')
            ? REACH_STATE.filterMaxValue + 1
            : 10;
          applySliderImmediate(Math.min(maxKm, curKm));
        }
      });
    }

    // スマホ下部シートのスワイプ開閉・閉鎖対応
    const panel = document.getElementById('reach-panel');
    const handle = document.getElementById('reach-sheet-handle');
    const header = panel ? panel.querySelector('.reach-panel-header') : null;
    const compactBar = document.getElementById('reach-compact-bar');
    if (panel) {
      let dragging = false;
      let startY = 0;
      let rawDeltaY = 0;
      const onStart = (e) => {
        if (window.innerWidth > 768) return;
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('#reach-slider-box')) return;
        if (e.touches.length !== 1) return;
        dragging = true;
        startY = e.touches[0].clientY;
        rawDeltaY = 0;
        panel.style.transition = 'none';
      };
      const onMove = (e) => {
        if (!dragging) return;
        rawDeltaY = e.touches[0].clientY - startY;
        const isCompact = panel.classList.contains('is-compact');
        if (isCompact) {
          if (Math.abs(rawDeltaY) > 5 && e.cancelable) e.preventDefault();
          const downY = Math.max(0, rawDeltaY);
          panel.style.transform = downY > 0 ? `translateY(${downY}px)` : '';
        } else {
          const downY = Math.max(0, rawDeltaY);
          if (downY > 5 && e.cancelable) e.preventDefault();
          panel.style.transform = `translateY(${downY}px)`;
        }
      };
      const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        const isCompact = panel.classList.contains('is-compact');
        panel.style.transition = 'transform 0.2s ease-out';
        if (isCompact) {
          if (rawDeltaY < -35) {
            panel.style.transform = '';
            setReachMobileCompact(false);
          } else if (rawDeltaY > 60) {
            panel.style.transform = 'translateY(100%)';
            setTimeout(() => toggleReachPanel(false), 200);
          } else {
            panel.style.transform = '';
          }
        } else {
          if (rawDeltaY > 80) {
            if (REACH_STATE.originId && REACH_STATE.currentResult) {
              panel.style.transform = '';
              setReachMobileCompact(true);
            } else {
              panel.style.transform = 'translateY(100%)';
              setTimeout(() => toggleReachPanel(false), 200);
            }
          } else {
            panel.style.transform = '';
          }
        }
      };
      [handle, header, compactBar].forEach(el => {
        if (!el) return;
        el.addEventListener('touchstart', onStart, { passive: true });
        el.addEventListener('touchmove', onMove, { passive: false });
        el.addEventListener('touchend', onEnd);
        el.addEventListener('touchcancel', () => {
          if (dragging) {
            dragging = false;
            panel.style.transition = 'transform 0.2s ease-out';
            panel.style.transform = '';
          }
        });
      });
    }

    renderReachLegendAndFilters();
  }

  // =======================================================
  // 9. マルス経路探索 UI & 地図連携
  // =======================================================
  const MAX_MANUAL_SPLIT_STATIONS = 50;
  const SPLIT_CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];

  function formatCircledIndex(idx) {
    return SPLIT_CIRCLED_NUMS[idx] || `(${idx + 1})`;
  }

  const ROUTE_STATE = {
    isOpen: false,
    mapPickMode: false,
    useShinkansen: false,
    searchMode: 'route',
    requireOneWay: false,
    shinkansenSegments: [], // [{ fromId, toId, fromName, toName, km, lineId }]
    activeRouteLayers: [],
    activePinLayers: [],
    lastResult: null,
    baseRouteResult: null,   // 経路検索モードの元ルート（通し）
    routeSplitResult: null,  // 後方互換用
    allSplitsResult: null,   // findAllSplitPatterns キャッシュ
    appliedSplitPlan: null,  // 適用中の分割プラン { mode, label, shortLabel, totalFare, throughFare, diffFromThrough, tickets }
    activeSplitIdx: -1,      // -1: 通し1枚表示
    activeSplitTicketIdx: 0, // 選択中分割案の中で表示中の切符インデックス
    splitModalOpen: false,
    splitModalTab: 'auto',   // 'auto' | 'manual'
    splitModalSelectedLevelIdx: 0,
    splitModalSelectedPatternIdx: 0,
    splitModalExpandedLevels: new Set(),
    splitModalManualIndices: [],
    splitModalManualCache: new Map(),
    splitModalLimitTimer: null,
    allowOverlapAcrossSplits: false,
    pendingAllowOverlapAcrossSplits: null,
    pendingAutoApplyOverlapSplit: false,
    stopoverRanges: [],      // [{ startIdx, endIdx, fromId, toId, fromName, toName }]
    stopoverInfeasibleReason: null,
    stopoverLastFeedback: null,
    unconstrainedSplitFare: null,
    pendingStopoverRanges: null,
    pendingSplitIndices: null,
    favoriteModalMode: 'save', // 'save' | 'rename'
    favoriteEditId: null,
    cheapestPlanResult: null, // 最安きっぷ結果オブジェクト
    activePlanIdx: 0,        // 選択中のプラン案インデックス (0, 1, 2)
    activeTicketIdx: 0,      // 選択中の切符インデックス
    cheapestReturn: true,    // 出発駅に戻る (周遊・往復)
    cheapestAutoOrder: true, // 訪問順おまかせ
    cheapestPreferStopover: false, // なるべく途中下車可能にする
    selectedSectionIdx: -1, // 選択・強調表示中の路線区間インデックス
    sectionFocusMarkers: [], // 強調表示中の始終点マーカー配列
    currentFareType: 'adult',    // 'adult' | 'child' | 'student'
    dimBackground: true,         // 経路ハイライト時に背景路線を薄く・通常駅を非表示
    sameFareAreaVisible: false,
    sameFareAreaResult: null,
    ticketDate: getLocalISODate()
  };

  // 全国の主要デフォルト新幹線区間 (初期状態または非該当時用)
  const DEFAULT_SHINKANSEN_PAIRS = [
    { from: '東京', to: '新大阪', fromId: 'tokyo', toId: 'shin-osaka', km: 552.6, line: '東海道新幹線', lineId: 'shinkansen-tokaido' },
    { from: '東京', to: '仙台', fromId: 'tokyo', toId: 'sendai', km: 351.8, line: '東北新幹線', lineId: 'shinkansen-tohoku' },
    { from: '東京', to: '金沢', fromId: 'tokyo', toId: 'kanazawa', km: 450.5, line: '北陸新幹線', lineId: 'shinkansen-hokuriku' },
    { from: '新大阪', to: '博多', fromId: 'shin-osaka', toId: 'hakata', km: 644.0, line: '山陽新幹線', lineId: 'shinkansen-sanyo' },
    { from: '博多', to: '鹿児島中央', fromId: 'hakata', toId: 'kagoshima-chuo', km: 288.9, line: '九州新幹線', lineId: 'shinkansen-kyushu' }
  ];

  // 在来線ターミナルから新幹線停車駅への対応マッピング
  const CITY_HUB_TO_SHINKANSEN = {
    'shinjuku': ['tokyo', 'shinagawa'],
    'shibuya': ['shinagawa', 'tokyo'],
    'ikebukuro': ['ueno', 'tokyo', 'omiya'],
    'akihabara': ['tokyo', 'ueno'],
    'kanda': ['tokyo', 'ueno'],
    'yokohama': ['shin-yokohama'],
    'tachikawa': ['tokyo', 'shin-yokohama'],
    'hachioji': ['shin-yokohama', 'tokyo'],
    'chiba': ['tokyo'],
    'st-fzkz': ['shin-osaka'],     // 大阪
    'tennoji': ['shin-osaka'],     // 天王寺
    'jr-nanba': ['shin-osaka'],    // JR難波
    'sannomiya': ['shin-kobe'],    // 三ノ宮
    'st-l6l6': ['shin-kobe'],      // 神戸
    'nara': ['kyoto', 'shin-osaka']
  };

  // 経路探索ボタンの活性・非活性管理
  function setSearchButtonEnabled(enabled) {
    const searchBtn = document.getElementById('btn-search-route');
    if (!searchBtn) return;
    searchBtn.disabled = !enabled;
  }

  // 条件変更後の「旧結果（未再探索）」表示を解除
  function clearRouteResultStale() {
    const resultContainer = document.getElementById('route-result-container');
    if (resultContainer) resultContainer.classList.remove('is-stale');
    const staleBanner = document.getElementById('route-stale-banner');
    if (staleBanner) staleBanner.style.display = 'none';
  }

  // 入力項目 (発着駅・経由駅・新幹線・モード等) の変更検知
  function markInputChanged() {
    setSearchButtonEnabled(true);
    const resultContainer = document.getElementById('route-result-container');
    const staleBanner = document.getElementById('route-stale-banner');
    if (resultContainer && resultContainer.style.display !== 'none') {
      resultContainer.classList.add('is-stale');
      if (staleBanner) staleBanner.style.display = 'flex';
    }
  }

  // 候補チップの手動向き反転状態マップ (pairKey -> boolean)
  const pairReversedMap = new Map();

  function getPairKey(pair) {
    const ids = [pair.fromId || pair.from, pair.toId || pair.to];
    return ids.slice().sort().join('--');
  }

  // ルート順序や手動指定に合わせて、ペアの現在の実効向き (from/to) を解決
  function getEffectivePair(pair) {
    const key = getPairKey(pair);
    let isReversed = pairReversedMap.get(key);

    if (isReversed === undefined) {
      isReversed = false;
      const order = [];
      if (ROUTE_STATE.lastResult && ROUTE_STATE.lastResult.allStationIds) {
        order.push(...ROUTE_STATE.lastResult.allStationIds);
      } else {
        const deptInput = document.getElementById('route-dept-input');
        const destInput = document.getElementById('route-dest-input');
        const viaInputs = document.querySelectorAll('.route-via-input');
        if (deptInput && deptInput.getAttribute('data-id')) order.push(deptInput.getAttribute('data-id'));
        viaInputs.forEach(v => {
          if (v.getAttribute('data-id')) order.push(v.getAttribute('data-id'));
        });
        if (destInput && destInput.getAttribute('data-id')) order.push(destInput.getAttribute('data-id'));
      }

      const idxFrom = order.indexOf(pair.fromId);
      const idxTo = order.indexOf(pair.toId);
      if (idxFrom >= 0 && idxTo >= 0 && idxTo < idxFrom) {
        isReversed = true;
      }
    }

    if (isReversed) {
      return {
        ...pair,
        from: pair.to,
        to: pair.from,
        fromId: pair.toId,
        toId: pair.fromId,
        isReversed: true
      };
    }
    return {
      ...pair,
      isReversed: false
    };
  }

  function toggleShinkansenSegment(pair) {
    if (!ROUTE_STATE.shinkansenSegments) ROUTE_STATE.shinkansenSegments = [];
    const idx = ROUTE_STATE.shinkansenSegments.findIndex(s =>
      (s.fromId === pair.fromId && s.toId === pair.toId) ||
      (s.fromId === pair.toId && s.toId === pair.fromId) ||
      (s.fromName === pair.from && s.toName === pair.to) ||
      (s.fromName === pair.to && s.toName === pair.from)
    );

    if (idx >= 0) {
      ROUTE_STATE.shinkansenSegments.splice(idx, 1);
    } else {
      ROUTE_STATE.shinkansenSegments.push({
        fromId: pair.fromId,
        toId: pair.toId,
        fromName: pair.from,
        toName: pair.to,
        km: pair.km,
        lineId: pair.lineId
      });
    }

    renderShinkansenSegmentsList();
    updateShinkansenCandidateChips();
    markInputChanged();
  }

  function swapShinkansenSegment(idx) {
    if (!ROUTE_STATE.shinkansenSegments || !ROUTE_STATE.shinkansenSegments[idx]) return;
    const seg = ROUTE_STATE.shinkansenSegments[idx];
    const tmpId = seg.fromId;
    const tmpName = seg.fromName;
    seg.fromId = seg.toId;
    seg.fromName = seg.toName;
    seg.toId = tmpId;
    seg.toName = tmpName;

    const key = [seg.fromId, seg.toId].sort().join('--');
    pairReversedMap.set(key, !pairReversedMap.get(key));

    renderShinkansenSegmentsList();
    updateShinkansenCandidateChips();
    markInputChanged();
  }

  function addShinkansenSegment(fromStOrId, toStOrId) {
    if (!fromStOrId || !toStOrId) return;
    const fromSt = typeof fromStOrId === 'string' ? (typeof STATIONS !== 'undefined' ? STATIONS[fromStOrId] : null) : fromStOrId;
    const toSt = typeof toStOrId === 'string' ? (typeof STATIONS !== 'undefined' ? STATIONS[toStOrId] : null) : toStOrId;
    if (!fromSt || !toSt) return;
    if (!ROUTE_STATE.shinkansenSegments) ROUTE_STATE.shinkansenSegments = [];
    const exists = ROUTE_STATE.shinkansenSegments.some(s => s.fromId === fromSt.id && s.toId === toSt.id);
    if (!exists) {
      const distInfo = calcShinkansenDistance(fromSt.id, toSt.id);
      ROUTE_STATE.shinkansenSegments.push({
        fromId: fromSt.id,
        toId: toSt.id,
        fromName: fromSt.name,
        toName: toSt.name,
        km: distInfo ? distInfo.km : 0,
        line: distInfo ? distInfo.line : '新幹線',
        lineId: distInfo ? distInfo.lineId : 'shinkansen'
      });
      renderShinkansenSegmentsList();
      updateShinkansenCandidateChips();
      markInputChanged();
    }
  }

  function removeShinkansenSegment(idx) {
    if (ROUTE_STATE.shinkansenSegments && ROUTE_STATE.shinkansenSegments[idx]) {
      ROUTE_STATE.shinkansenSegments.splice(idx, 1);
      renderShinkansenSegmentsList();
      updateShinkansenCandidateChips();
      markInputChanged();
    }
  }

  // キャッシュされた経路探索グラフ
  let ROUTE_ENGINE_GRAPH = null;

  // 同一新幹線路線上の営業キロ算出 (完全非再帰・O(1)・駅ID/駅名両対応・edgeDistances積算フォールバック)
  function calcDirectShinkansenDistance(fromId, toId) {
    if (!fromId || !toId || fromId === toId || !LINES) return null;
    const st1 = STATIONS[fromId] || Object.values(STATIONS).find(s => s.name === fromId);
    const st2 = STATIONS[toId] || Object.values(STATIONS).find(s => s.name === toId);
    const id1 = st1 ? st1.id : fromId;
    const id2 = st2 ? st2.id : toId;
    const name1 = st1 ? st1.name : fromId;
    const name2 = st2 ? st2.name : toId;

    const shLines = LINES.filter(l => l.category === 'shinkansen');

    for (const line of shLines) {
      const stIds = line.stations || [];
      let idx1 = stIds.indexOf(id1);
      let idx2 = stIds.indexOf(id2);
      if (idx1 < 0 && st1) idx1 = stIds.findIndex(sid => STATIONS[sid] && STATIONS[sid].name === name1);
      if (idx2 < 0 && st2) idx2 = stIds.findIndex(sid => STATIONS[sid] && STATIONS[sid].name === name2);

      if (idx1 >= 0 && idx2 >= 0) {
        // A. stationKilos による計算 (駅IDキーまたは駅名キーの両方に対応)
        if (line.stationKilos) {
          const k1 = line.stationKilos[id1] !== undefined ? line.stationKilos[id1] : line.stationKilos[name1];
          const k2 = line.stationKilos[id2] !== undefined ? line.stationKilos[id2] : line.stationKilos[name2];
          if (k1 !== undefined && k2 !== undefined) {
            const dist = Math.abs(Math.round((k2 - k1) * 10) / 10);
            return { km: dist, line: line.name, lineId: line.id };
          }
        }

        // B. edgeDistances による累積加算フォールバック
        if (line.edgeDistances) {
          const startIdx = Math.min(idx1, idx2);
          const endIdx = Math.max(idx1, idx2);
          let sumKm = 0, ok = true;
          for (let i = startIdx; i < endIdx; i++) {
            const sA = stIds[i], sB = stIds[i + 1];
            const nA = STATIONS[sA] ? STATIONS[sA].name : sA;
            const nB = STATIONS[sB] ? STATIONS[sB].name : sB;
            const d = line.edgeDistances[`${sA}-${sB}`] ?? line.edgeDistances[`${sB}-${sA}`] ??
                      line.edgeDistances[`${sA}--${sB}`] ?? line.edgeDistances[`${sB}--${sA}`] ??
                      line.edgeDistances[`${nA}-${nB}`] ?? line.edgeDistances[`${nB}-${nA}`] ??
                      line.edgeDistances[`${nA}--${nB}`] ?? line.edgeDistances[`${nB}--${nA}`];
            if (d !== undefined && d > 0) {
              sumKm += d;
            } else {
              ok = false;
              break;
            }
          }
          if (ok && sumKm > 0) {
            return { km: Math.round(sumKm * 10) / 10, line: line.name, lineId: line.id };
          }
        }
      }
    }
    return null;
  }

  // 新幹線駅ペアの高速営業キロ算出 (LINESとofficial-kilosからO(1)で直接計算・非再帰・全主要新幹線ハブ網羅)
  function calcShinkansenDistance(fromId, toId, depth = 0) {
    if (!fromId || !toId || fromId === toId || !LINES || depth > 2) return null;

    // 1. 同一新幹線路線上にある場合 (直通)
    const direct = calcDirectShinkansenDistance(fromId, toId);
    if (direct) return direct;

    // 2. 接続する主要新幹線路線跨ぎ (東海道〜山陽: 新大阪、山陽〜九州: 博多、東北〜北海道: 新青森、東海道〜東北: 東京、上越〜北陸: 高崎、東北〜上越・北陸: 大宮、東北〜山形: 福島、東北〜秋田: 盛岡)
    const throughBridges = [
      { hub: 'shin-osaka', name: '東海道・山陽新幹線', lineId: 'shinkansen-tokaido' },
      { hub: 'hakata', name: '山陽・九州新幹線', lineId: 'shinkansen-sanyo' },
      { hub: 'shin-aomori', name: '東北・北海道新幹線', lineId: 'shinkansen-tohoku' },
      { hub: 'tokyo', name: '東海道・東北新幹線', lineId: 'shinkansen-tokaido' },
      { hub: 'omiya', name: '東北・上越・北陸新幹線', lineId: 'shinkansen-tohoku' },
      { hub: 'takasaki', name: '上越・北陸新幹線', lineId: 'shinkansen-joetsu' },
      { hub: 'fukushima', name: '東北・山形新幹線', lineId: 'shinkansen-tohoku' },
      { hub: 'morioka', name: '東北・秋田新幹線', lineId: 'shinkansen-tohoku' }
    ];

    for (const b of throughBridges) {
      if (fromId !== b.hub && toId !== b.hub) {
        const leg1 = calcDirectShinkansenDistance(fromId, b.hub);
        const leg2 = calcDirectShinkansenDistance(b.hub, toId);
        if (leg1 && leg2 && leg1.km > 0 && leg2.km > 0) {
          return {
            km: Math.round((leg1.km + leg2.km) * 10) / 10,
            line: b.name,
            lineId: b.lineId
          };
        }
      }
    }

    // 3. 2回乗り継ぎ (東海道〜山陽〜九州: 新大阪と博多経由)
    const legSanyo = calcDirectShinkansenDistance('shin-osaka', 'hakata');
    if (legSanyo) {
      const legTokaido = calcDirectShinkansenDistance(fromId, 'shin-osaka');
      const legKyushu = calcDirectShinkansenDistance('hakata', toId);
      if (legTokaido && legKyushu) {
        return {
          km: Math.round((legTokaido.km + legSanyo.km + legKyushu.km) * 10) / 10,
          line: '東海道・山陽・九州新幹線',
          lineId: 'shinkansen-tokaido'
        };
      }
      const legKyushuRev = calcDirectShinkansenDistance(fromId, 'hakata');
      const legTokaidoRev = calcDirectShinkansenDistance('shin-osaka', toId);
      if (legKyushuRev && legTokaidoRev) {
        return {
          km: Math.round((legKyushuRev.km + legSanyo.km + legTokaidoRev.km) * 10) / 10,
          line: '山陽・九州・東海道新幹線',
          lineId: 'shinkansen-tokaido'
        };
      }
    }

    // 4. フォールバック: キャッシュ済みグラフでの探索 (buildGraph再呼び出しは行わない)
    if (ROUTE_ENGINE_GRAPH && window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.findLeg) {
      try {
        const leg = window.JR_ROUTE_ENGINE.findLeg(ROUTE_ENGINE_GRAPH, fromId, toId, { allowShinkansen: true, forceShinkansen: true });
        if (leg && leg.length > 0) {
          const allShinkansen = leg.every(s => (s.lineCategory === 'shinkansen' || (s.lineName && s.lineName.includes('新幹線'))));
          if (allShinkansen) {
            const kmTenths = leg.reduce((sum, s) => sum + Math.round((s.dist || s.km) * 10), 0);
            return {
              km: kmTenths / 10,
              line: leg[0].lineName || '新幹線',
              lineId: leg[0].lineId
            };
          }
        }
      } catch (e) {}
    }

    return null;
  }

  // ルートから関連する新幹線候補ペアを動的に抽出 (第三セクター並行在来線区間・ルート文脈ハブ厳選)
  function getRelevantShinkansenPairs(explicitDeptSt, explicitDestSt) {
    const isShinkansenStation = (id) => {
      if (!id || !STATIONS[id]) return false;
      const st = STATIONS[id];
      return !!(st.lines && st.lines.some(l => l.startsWith('shinkansen-')));
    };

    const candidates = [];
    const seenPairs = new Set();

    const addCandidatePair = (fromId, toId, priority = 0) => {
      if (!fromId || !toId || fromId === toId) return;
      const pairKey = [fromId, toId].sort().join('--');
      if (seenPairs.has(pairKey)) return;

      const shDist = calcShinkansenDistance(fromId, toId);
      if (shDist && shDist.km > 0) {
        seenPairs.add(pairKey);
        candidates.push({
          from: STATIONS[fromId].name,
          to: STATIONS[toId].name,
          fromId: fromId,
          toId: toId,
          km: shDist.km,
          line: shDist.line,
          lineId: shDist.lineId,
          priority: priority
        });
      }
    };

    const deptInput = document.getElementById('route-dept-input');
    const destInput = document.getElementById('route-dest-input');

    const deptSt = explicitDeptSt ? (typeof explicitDeptSt === 'string' ? STATIONS[explicitDeptSt] : explicitDeptSt) : resolveStation(deptInput);
    const destSt = explicitDestSt ? (typeof explicitDestSt === 'string' ? STATIONS[explicitDestSt] : explicitDestSt) : resolveStation(destInput);

    const viaInputs = document.querySelectorAll('.route-via-input');
    const viaSts = [];
    viaInputs.forEach(inp => {
      const st = resolveStation(inp);
      if (st) viaSts.push(st);
    });

    const inputChain = [deptSt, ...viaSts, destSt].filter(Boolean);

    // 全国主要新幹線接続ハブ
    const MAJOR_SHINKANSEN_HUBS = new Set([
      'tokyo', 'shinagawa', 'shin-yokohama', 'shizuoka', 'hamamatsu', 'nagoya', 'kyoto', 'shin-osaka', 'shin-kobe', 'okayama', 'hiroshima', 'kokura', 'hakata',
      'ueno', 'omiya', 'utsunomiya', 'koriyama', 'fukushima', 'sendai', 'morioka', 'hachinohe', 'shin-aomori', 'shin-hakodate-hokuto',
      'takasaki', 'echigo-yuzawa', 'nagaoka', 'niigata', 'karuizawa', 'nagano', 'toyama', 'kanazawa', 'fukui', 'tsuruga',
      'yamagata', 'shinjo', 'akita', 'kumamoto', 'kagoshima-chuo', 'takeo-onsen', 'nagasaki'
    ]);

    if (inputChain.length >= 2) {
      // 1. ルート文脈 (発着・経由および探索経路) 上に存在する新幹線駅を順序通り抽出
      const routeShIds = [];
      const seenSh = new Set();

      const addShStation = (id) => {
        if (id && isShinkansenStation(id) && !seenSh.has(id)) {
          seenSh.add(id);
          routeShIds.push(id);
        }
      };

      // lastResult があればその通過駅を採用
      if (ROUTE_STATE.lastResult && ROUTE_STATE.lastResult.allStationIds) {
        ROUTE_STATE.lastResult.allStationIds.forEach(addShStation);
      }

      // inputChain の各区間を新幹線許可探索して直接的な新幹線駅経路を取得
      for (let k = 0; k < inputChain.length - 1; k++) {
        const u = inputChain[k];
        const v = inputChain[k + 1];

        if (isShinkansenStation(u.id)) addShStation(u.id);

        if (window.JR_ROUTE_ENGINE && ROUTE_ENGINE_GRAPH && u.id !== v.id) {
          try {
            const leg = window.JR_ROUTE_ENGINE.findLeg(
              ROUTE_ENGINE_GRAPH,
              u.id,
              v.id,
              { allowShinkansen: true }
            );
            if (leg && Array.isArray(leg)) {
              leg.forEach(step => {
                if (step && step.to) addShStation(step.to);
              });
            }
          } catch (e) {}
        }

        if (isShinkansenStation(v.id)) addShStation(v.id);
      }

      // 発駅・着駅自身が新幹線駅の場合は、端点位置を明確に一致させる
      let firstSh = routeShIds[0];
      let lastSh = routeShIds[routeShIds.length - 1];

      if (deptSt && isShinkansenStation(deptSt.id)) {
        firstSh = deptSt.id;
      }
      if (destSt && isShinkansenStation(destSt.id)) {
        lastSh = destSt.id;
      }

      // 2. 収集した新幹線駅から、優先度付きで候補ペアを生成
      if (firstSh && lastSh && firstSh !== lastSh) {
        // 優先度 1: 発駅側新幹線駅 〜 着駅側新幹線駅 (最優先)
        addCandidatePair(firstSh, lastSh, 1000);

        // 発駅が新幹線駅でない場合、経路上の各主要乗換駅 〜 着駅側新幹線駅 (最優先候補に追加)
        if (deptSt && !isShinkansenStation(deptSt.id)) {
          for (let i = 0; i < routeShIds.length; i++) {
            const entry = routeShIds[i];
            if (entry !== lastSh && MAJOR_SHINKANSEN_HUBS.has(entry)) {
              addCandidatePair(entry, lastSh, 950 - i);
            }
          }
        }

        // 優先度 2: 発駅側新幹線駅 〜 経路上の主要ハブ駅
        for (let i = routeShIds.length - 1; i >= 0; i--) {
          const mid = routeShIds[i];
          if (mid !== firstSh && mid !== lastSh && MAJOR_SHINKANSEN_HUBS.has(mid)) {
            addCandidatePair(firstSh, mid, 800 + i);
          }
        }

        // 優先度 3: 経路上の主要ハブ駅 〜 着駅側新幹線駅
        for (let i = 0; i < routeShIds.length; i++) {
          const mid = routeShIds[i];
          if (mid !== firstSh && mid !== lastSh && MAJOR_SHINKANSEN_HUBS.has(mid)) {
            addCandidatePair(mid, lastSh, 600 - i);
          }
        }

        // 優先度 4: 経路上の主要ハブ駅同士
        for (let i = 0; i < routeShIds.length; i++) {
          for (let j = i + 1; j < routeShIds.length; j++) {
            const mid1 = routeShIds[i];
            const mid2 = routeShIds[j];
            if (mid1 !== firstSh && mid2 !== lastSh && MAJOR_SHINKANSEN_HUBS.has(mid1) && MAJOR_SHINKANSEN_HUBS.has(mid2)) {
              addCandidatePair(mid1, mid2, 400);
            }
          }
        }

        // 優先度 5: 発駅からの近隣新幹線区間
        for (let i = 0; i < routeShIds.length; i++) {
          if (routeShIds[i] !== firstSh) {
            addCandidatePair(firstSh, routeShIds[i], 200 - i);
          }
        }
      }
    } else if (inputChain.length === 1) {
      // 発駅のみ入力時は、その駅が所属する新幹線路線の主要ハブを提示
      const singleSt = inputChain[0];
      if (isShinkansenStation(singleSt.id)) {
        const myLines = LINES.filter(l => l.category === 'shinkansen' && l.stations.includes(singleSt.id));
        myLines.forEach(line => {
          line.stations.forEach(stId => {
            if (stId !== singleSt.id && MAJOR_SHINKANSEN_HUBS.has(stId)) {
              addCandidatePair(singleSt.id, stId, 100);
            }
          });
        });
      }
    }

    // 優先度順にソートして上位10件に絞り込み
    candidates.sort((a, b) => (b.priority || 0) - (a.priority || 0));
    const resultCandidates = candidates.slice(0, 10);

    // 選択中セグメントの保持 (候補に含まれていない場合も先頭に追加して解除可能に)
    if (ROUTE_STATE.shinkansenSegments && ROUTE_STATE.shinkansenSegments.length > 0) {
      ROUTE_STATE.shinkansenSegments.forEach(seg => {
        const pairKey = [seg.fromId, seg.toId].sort().join('--');
        const exists = resultCandidates.some(c => [c.fromId, c.toId].sort().join('--') === pairKey);
        if (!exists) {
          resultCandidates.unshift({
            from: seg.fromName || (STATIONS[seg.fromId] ? STATIONS[seg.fromId].name : seg.fromId),
            to: seg.toName || (STATIONS[seg.toId] ? STATIONS[seg.toId].name : seg.toId),
            fromId: seg.fromId,
            toId: seg.toId,
            km: seg.km || 0,
            line: seg.line,
            lineId: seg.lineId,
            priority: 9999
          });
        }
      });
    }

    return resultCandidates.length > 0 ? resultCandidates : DEFAULT_SHINKANSEN_PAIRS;
  }

  // 全国主要新幹線ハブ一覧 (ルート未入力時やフォールバック用)
  const MAJOR_SHINKANSEN_STATIONS = [
    // 東海道・山陽・九州
    'tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami', 'mishima', 'shizuoka', 'hamamatsu', 'toyohashi', 'nagoya', 'kyoto', 'shin-osaka', 'shin-kobe', 'himeji', 'okayama', 'hiroshima', 'shin-yamaguchi', 'kokura', 'hakata', 'kumamoto', 'kagoshima-chuo',
    // 東北・北海道・山形・秋田
    'ueno', 'omiya', 'utsunomiya', 'koriyama', 'fukushima', 'sendai', 'morioka', 'hachinohe', 'shin-aomori', 'shin-hakodate-hokuto', 'yamagata', 'shinjo', 'akita',
    // 上越・北陸
    'takasaki', 'echigo-yuzawa', 'nagaoka', 'niigata', 'karuizawa', 'nagano', 'toyama', 'kanazawa', 'fukui', 'tsuruga'
  ];

  // 新幹線路線上の停車駅を進行方向順に取得 (同一路線および主要ハブ経由の直通・接続)
  function getShinkansenLineStationPath(fromId, toId) {
    if (!fromId || !toId || fromId === toId || !LINES) return [];
    const shLines = LINES.filter(l => l.category === 'shinkansen');
    for (const line of shLines) {
      const stIds = line.stations || [];
      const idx1 = stIds.indexOf(fromId);
      const idx2 = stIds.indexOf(toId);
      if (idx1 >= 0 && idx2 >= 0) {
        if (idx1 < idx2) {
          return stIds.slice(idx1, idx2 + 1);
        } else {
          return stIds.slice(idx2, idx1 + 1).reverse();
        }
      }
    }
    // 主要ハブ経由の接続 (新大阪、大宮、高崎、博多、東京、盛岡、福島)
    const hubs = ['shin-osaka', 'omiya', 'takasaki', 'hakata', 'tokyo', 'morioka', 'fukushima'];
    for (const hub of hubs) {
      if (fromId !== hub && toId !== hub) {
        let p1 = null, p2 = null;
        for (const line of shLines) {
          const stIds = line.stations || [];
          const iF = stIds.indexOf(fromId), iH = stIds.indexOf(hub);
          if (iF >= 0 && iH >= 0) {
            p1 = iF < iH ? stIds.slice(iF, iH + 1) : stIds.slice(iH, iF + 1).reverse();
            break;
          }
        }
        if (!p1) continue;
        for (const line of shLines) {
          const stIds = line.stations || [];
          const iH = stIds.indexOf(hub), iT = stIds.indexOf(toId);
          if (iH >= 0 && iT >= 0) {
            p2 = iH < iT ? stIds.slice(iH, iT + 1) : stIds.slice(iT, iH + 1).reverse();
            break;
          }
        }
        if (p1 && p2) {
          return [...p1, ...p2.slice(1)];
        }
      }
    }
    return [];
  }

  // 東京山手線内 (旅規第87条) 駅名Set
  const YAMANOTE_ZONE_NAMES = new Set([
    '東京', '有楽町', '新橋', '浜松町', '田町', '高輪ゲートウェイ', '品川',
    '大崎', '五反田', '目黒', '恵比寿', '渋谷', '原宿', '代々木', '新宿',
    '新大久保', '高田馬場', '目白', '池袋', '大塚', '巣鴨', '駒込', '田端',
    '西日暮里', '日暮里', '鶯谷', '上野', '御徒町', '秋葉原', '神田',
    '御茶ノ水', '水道橋', '飯田橋', '市ヶ谷', '四ツ谷', '信濃町', '千駄ヶ谷'
  ]);

  // 駅が東京山手線内ゾーンに属するか判定
  function isYamanoteZoneStation(stOrId) {
    if (!stOrId) return false;
    const st = typeof stOrId === 'string' ? (STATIONS[stOrId] || { name: stOrId }) : stOrId;
    const name = st.name || (typeof stOrId === 'string' ? stOrId : '');
    let yamanoteSet = YAMANOTE_ZONE_NAMES;
    if (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA && window.JR_FARE_RULES_DATA.SPECIFIC_CITY_ZONES && window.JR_FARE_RULES_DATA.SPECIFIC_CITY_ZONES.yamanote) {
      yamanoteSet = window.JR_FARE_RULES_DATA.SPECIFIC_CITY_ZONES.yamanote.stationNames;
    } else if (typeof require !== 'undefined') {
      try {
        const frd = require('./data/fare-rules-data.js');
        if (frd && frd.SPECIFIC_CITY_ZONES && frd.SPECIFIC_CITY_ZONES.yamanote) {
          yamanoteSet = frd.SPECIFIC_CITY_ZONES.yamanote.stationNames;
        }
      } catch(e) {}
    }
    if (!yamanoteSet.has(name)) return false;
    if (st.lat != null && st.lng != null) {
      const tokyoSt = STATIONS['tokyo'];
      if (tokyoSt && tokyoSt.lat != null) {
        const dLat = Math.abs(st.lat - tokyoSt.lat);
        const dLng = Math.abs(st.lng - tokyoSt.lng);
        if (dLat > 0.5 || dLng > 0.5) return false;
      }
    }
    return true;
  }

  // 新幹線駅の順序マスタ (系統別・進行方向順整列用)
  const TOKAIDO_SANYO_ORDER = [
    'tokyo', 'shinagawa', 'shin-yokohama', 'odawara', 'atami', 'mishima', 'shin-fuji',
    'shizuoka', 'kakegawa', 'hamamatsu', 'toyohashi', 'mikawa-anjo', 'nagoya',
    'gifu-hashima', 'maibara', 'kyoto', 'shin-osaka', 'shin-kobe', 'nishi-akashi',
    'himeji', 'aioi', 'okayama', 'shin-kurashiki', 'fukuyama', 'shin-onomichi',
    'mihara', 'higashi-hiroshima', 'hiroshima', 'shin-iwakuni', 'tokuyama',
    'shin-yamaguchi', 'asa', 'shin-shimonoseki', 'kokura', 'hakata',
    'shin-tosu', 'kurume', 'chikugo-funagoya', 'shin-omuta', 'shin-tamana',
    'kumamoto', 'shin-yatsushiro', 'shin-minamata', 'izumi', 'st-gevc-1', 'kagoshima-chuo'
  ];

  const TOHOKU_ORDER = [
    'tokyo', 'ueno', 'omiya', 'oyama', 'utsunomiya', 'nasushiobara', 'shin-shirakawa',
    'koriyama', 'fukushima', 'st-fg858s', 'sendai', 'st-es8p', 'st-dx8jzh',
    'ichinoseki', 'st-e3qtyh', 'kitakami', 'morioka', 'st-91cprs',
    'st-dwdo', 'hachinohe', 'st-xn012o', 'shin-aomori'
  ];

  const JOETSU_ORDER = [
    'tokyo', 'ueno', 'omiya', 'kumagaya', 'honjowaseda', 'takasaki', 'jomokogen',
    'echigo-yuzawa', 'st-j1ka', 'nagaoka', 'st-h22od', 'niigata'
  ];

  const HOKURIKU_ORDER = [
    'tokyo', 'ueno', 'omiya', 'kumagaya', 'honjowaseda', 'takasaki', 'annakaharuna',
    'karuizawa', 'sakudaira', 'ueda', 'nagano', 'iiyama', 'st-afiv4v',
    'itoigawa', 'kurobe-unazukionsen', 'toyama', 'shin-takaoka', 'kanazawa',
    'komatsu', 'kaga-onsen', 'awara-onsen', 'fukui', 'echizen-takefu', 'tsuruga'
  ];

  // ルートから関連する新幹線停車駅を進行方向順に抽出
  function getRelevantShinkansenStationList(explicitDeptSt, explicitDestSt) {
    const isShinkansenStation = (id) => {
      if (!id || !STATIONS[id]) return false;
      const st = STATIONS[id];
      return !!(st.lines && st.lines.some(l => l.startsWith('shinkansen-')));
    };

    const deptInput = document.getElementById('route-dept-input');
    const destInput = document.getElementById('route-dest-input');

    const deptSt = explicitDeptSt ? (typeof explicitDeptSt === 'string' ? STATIONS[explicitDeptSt] : explicitDeptSt) : resolveStation(deptInput);
    const destSt = explicitDestSt ? (typeof explicitDestSt === 'string' ? STATIONS[explicitDestSt] : explicitDestSt) : resolveStation(destInput);

    const viaInputs = document.querySelectorAll('.route-via-input');
    const viaSts = [];
    viaInputs.forEach(inp => {
      const st = resolveStation(inp);
      if (st) viaSts.push(st);
    });

    const inputChain = [deptSt, ...viaSts, destSt].filter(Boolean);

    // 発駅・着駅が揃っていない場合は空配列を返却 (単駅・全国フォールバック廃止)
    if (inputChain.length < 2) {
      return [];
    }

    const inputIds = inputChain.map(s => s.id);
    // 現在の入力欄と前回の探索結果が完全一致している場合のみ lastResult を参照
    const isLastResultMatching = ROUTE_STATE.lastResult &&
      Array.isArray(ROUTE_STATE.lastResult.stops) &&
      ROUTE_STATE.lastResult.stops.length === inputIds.length &&
      ROUTE_STATE.lastResult.stops.every((id, idx) => id === inputIds[idx]);

    const rawShIds = new Set();
    const allVisitedIds = new Set(inputIds);

    let hasYamanoteZone = inputChain.some(st => isYamanoteZoneStation(st));

    // 1. 直近の完全一致する探索結果があれば反映
    if (isLastResultMatching && ROUTE_STATE.lastResult) {
      if (ROUTE_STATE.lastResult.allStationIds) {
        ROUTE_STATE.lastResult.allStationIds.forEach(id => {
          allVisitedIds.add(id);
          if (isYamanoteZoneStation(id)) hasYamanoteZone = true;
          if (isShinkansenStation(id)) rawShIds.add(id);
        });
      }
      if (ROUTE_STATE.lastResult.fullSegments) {
        ROUTE_STATE.lastResult.fullSegments.forEach(step => {
          if (step.lineId === 'yamanote') hasYamanoteZone = true;
          if (step.from) {
            allVisitedIds.add(step.from);
            if (isYamanoteZoneStation(step.from)) hasYamanoteZone = true;
            if (isShinkansenStation(step.from)) rawShIds.add(step.from);
          }
          if (step.to) {
            allVisitedIds.add(step.to);
            if (isYamanoteZoneStation(step.to)) hasYamanoteZone = true;
            if (isShinkansenStation(step.to)) rawShIds.add(step.to);
          }
        });
      }
    }

    // 2. inputChain の各区間を探索して通過駅・新幹線駅を収集
    const engineGraph = ROUTE_ENGINE_GRAPH || (window.JR_ROUTE_ENGINE && window.JR_ROUTE_ENGINE.buildGraph && window.JR_ROUTE_ENGINE.buildGraph());

    for (let k = 0; k < inputChain.length - 1; k++) {
      const u = inputChain[k];
      const v = inputChain[k + 1];

      const directShPath = getShinkansenLineStationPath(u.id, v.id);
      if (directShPath && directShPath.length >= 2) {
        directShPath.forEach(id => {
          allVisitedIds.add(id);
          rawShIds.add(id);
        });
      } else {
        if (isShinkansenStation(u.id)) rawShIds.add(u.id);

        if (window.JR_ROUTE_ENGINE && engineGraph && u.id !== v.id) {
          const routeModes = [
            { allowShinkansen: false },
            { allowShinkansen: true }
          ];

          for (const opt of routeModes) {
            try {
              const leg = window.JR_ROUTE_ENGINE.findLeg(engineGraph, u.id, v.id, opt);
              if (leg && Array.isArray(leg)) {
                leg.forEach(step => {
                  if (step.lineId === 'yamanote') hasYamanoteZone = true;
                  if (step.from) {
                    allVisitedIds.add(step.from);
                    if (isYamanoteZoneStation(step.from)) hasYamanoteZone = true;
                    if (isShinkansenStation(step.from)) rawShIds.add(step.from);
                  }
                  if (step.to) {
                    allVisitedIds.add(step.to);
                    if (isYamanoteZoneStation(step.to)) hasYamanoteZone = true;
                    if (isShinkansenStation(step.to)) rawShIds.add(step.to);
                  }
                });
              }
            } catch (e) {}
          }
        }

        if (isShinkansenStation(v.id)) rawShIds.add(v.id);
      }
    }

    // 山手線内を通らず、新幹線駅も2駅未満なら空配列 (全国フォールバック完全廃止)
    if (!hasYamanoteZone && rawShIds.size < 2) {
      return [];
    }

    const dept = inputChain[0];
    const dest = inputChain[inputChain.length - 1];

    const tokaidoStations = Array.from(rawShIds).filter(id => TOKAIDO_SANYO_ORDER.includes(id) && id !== 'tokyo' && id !== 'shinagawa');
    const northStations = Array.from(rawShIds).filter(id => (TOHOKU_ORDER.includes(id) || JOETSU_ORDER.includes(id) || HOKURIKU_ORDER.includes(id)) && id !== 'tokyo' && id !== 'ueno');

    let resultIds = [];

    if (tokaidoStations.length > 0) {
      // 東海道・山陽新幹線主体のルート
      const isWestbound = (dest.lng != null && dept.lng != null) ? (dest.lng < dept.lng || dest.lat < dept.lat) : true;

      const sortedTokaido = Array.from(rawShIds)
        .filter(id => TOKAIDO_SANYO_ORDER.includes(id) && id !== 'tokyo' && id !== 'shinagawa')
        .sort((a, b) => TOKAIDO_SANYO_ORDER.indexOf(a) - TOKAIDO_SANYO_ORDER.indexOf(b));

      if (isWestbound) {
        const prefix = hasYamanoteZone ? ['ueno', 'tokyo', 'shinagawa'] : (rawShIds.has('tokyo') ? (rawShIds.has('shinagawa') ? ['tokyo', 'shinagawa'] : ['tokyo']) : (rawShIds.has('shinagawa') ? ['shinagawa'] : []));
        const resSet = new Set(prefix);
        sortedTokaido.forEach(id => resSet.add(id));
        resultIds = Array.from(resSet);
      } else {
        const suffix = hasYamanoteZone ? ['shinagawa', 'tokyo', 'ueno'] : (rawShIds.has('shinagawa') ? (rawShIds.has('tokyo') ? ['shinagawa', 'tokyo'] : ['shinagawa']) : (rawShIds.has('tokyo') ? ['tokyo'] : []));
        const resSet = new Set(sortedTokaido.reverse());
        suffix.forEach(id => resSet.add(id));
        resultIds = Array.from(resSet);
      }
    } else if (northStations.length > 0) {
      // 東北・上越・北陸新幹線主体のルート
      const isNorthbound = (dest.lat != null && dept.lat != null) ? (dest.lat > dept.lat || dest.lng > dept.lng) : true;

      const masterOrder = northStations.some(id => TOHOKU_ORDER.includes(id)) ? TOHOKU_ORDER : (northStations.some(id => JOETSU_ORDER.includes(id)) ? JOETSU_ORDER : HOKURIKU_ORDER);
      const sortedNorth = Array.from(rawShIds)
        .filter(id => masterOrder.includes(id) && id !== 'tokyo' && id !== 'ueno')
        .sort((a, b) => masterOrder.indexOf(a) - masterOrder.indexOf(b));

      if (isNorthbound) {
        const prefix = hasYamanoteZone ? ['shinagawa', 'tokyo', 'ueno'] : (rawShIds.has('tokyo') ? (rawShIds.has('ueno') ? ['tokyo', 'ueno'] : ['tokyo']) : (rawShIds.has('ueno') ? ['ueno'] : []));
        const resSet = new Set(prefix);
        sortedNorth.forEach(id => resSet.add(id));
        resultIds = Array.from(resSet);
      } else {
        const suffix = hasYamanoteZone ? ['ueno', 'tokyo', 'shinagawa'] : (rawShIds.has('ueno') ? (rawShIds.has('tokyo') ? ['ueno', 'tokyo'] : ['ueno']) : (rawShIds.has('tokyo') ? ['tokyo'] : []));
        const resSet = new Set(sortedNorth.reverse());
        suffix.forEach(id => resSet.add(id));
        resultIds = Array.from(resSet);
      }
    } else if (hasYamanoteZone) {
      // 山手線内のみの移動 (御茶ノ水 -> 甲府、新宿 -> 渋谷 等)
      resultIds = ['shinagawa', 'tokyo', 'ueno'];
    } else {
      resultIds = Array.from(rawShIds);
    }

    if (resultIds.length >= 2) {
      return resultIds.map(id => STATIONS[id]).filter(Boolean);
    }

    return [];
  }

  // デフォルト新幹線区間プリセットの決定
  function determineDefaultPreset(stationList, deptSt, destSt) {
    if (!stationList || stationList.length < 2) return null;
    const fromSt = typeof deptSt === 'string' ? STATIONS[deptSt] : deptSt;
    const toSt = typeof destSt === 'string' ? STATIONS[destSt] : destSt;

    let bestPair = null;
    let bestScore = -Infinity;

    for (let i = 0; i < stationList.length; i++) {
      for (let j = 0; j < stationList.length; j++) {
        if (i === j) continue;
        const s1 = stationList[i];
        const s2 = stationList[j];
        const distInfo = calcShinkansenDistance(s1.id, s2.id);
        if (!distInfo || distInfo.km <= 0) continue;

        let score = 0;
        // 順方向 (i < j) を優遇
        if (i < j) score += 50;

        // 発駅一致
        if (fromSt && s1.id === fromSt.id) score += 100;
        // 着駅一致
        if (toSt && s2.id === toSt.id) score += 100;
        // 新幹線駅名対応 (大阪 -> 新大阪)
        if (toSt && s2.name === '新' + toSt.name) score += 95;
        if (fromSt && s1.name === '新' + fromSt.name) score += 95;

        // 東海道新幹線を利用する場合: 東京・品川からの乗車を強く優先、上野発はペナルティ
        if (distInfo.line && distInfo.line.includes('東海道')) {
          if (s1.id === 'ueno') score -= 50;
          if (s1.id === 'tokyo' || s1.id === 'shinagawa') score += 40;
        }
        // 東北・上越・北陸新幹線を利用する場合: 東京・上野からの乗車を強く優先、品川発はペナルティ
        if (distInfo.line && (distInfo.line.includes('東北') || distInfo.line.includes('上越') || distInfo.line.includes('北陸'))) {
          if (s1.id === 'shinagawa') score -= 50;
          if (s1.id === 'tokyo') score += 40;
        }

        // 距離ボーナス (最長区間を優先)
        score += distInfo.km * 0.1;

        if (score > bestScore) {
          bestScore = score;
          bestPair = { from: s1, to: s2, km: distInfo.km };
        }
      }
    }

    return bestPair;
  }

  let lastStationListIds = '';

  // ルート連動の新幹線乗車・降車駅セレクタUIを更新
  function updateShinkansenSelectors() {
    const fromSelect = document.getElementById('shinkansen-from-select');
    const toSelect = document.getElementById('shinkansen-to-select');
    const swapBtn = document.getElementById('btn-swap-shinkansen-select');
    const addBtn = document.getElementById('btn-add-shinkansen-select');
    const distEl = document.getElementById('shinkansen-select-dist');
    const lineEl = document.getElementById('shinkansen-select-line');
    if (!fromSelect || !toSelect) return;

    // 非表示の新幹線セレクタ更新の遅延評価:
    // cheapestモードのとき、またはパネルが非表示のときは重い探索をスキップ
    const shinkansenSegsPanel = document.getElementById('shinkansen-segments-panel');
    const isPanelVisible = shinkansenSegsPanel && shinkansenSegsPanel.style.display !== 'none';
    if (ROUTE_STATE.searchMode === 'cheapest' || !isPanelVisible) {
      return;
    }

    const stationList = getRelevantShinkansenStationList();

    // 候補が2駅未満（新幹線区間なし、または未入力時）の場合はセレクトとボタンを完全無効化
    if (!stationList || stationList.length < 2) {
      lastStationListIds = '';
      const deptInput = document.getElementById('route-dept-input');
      const destInput = document.getElementById('route-dest-input');
      const hasInputs = deptInput && destInput && deptInput.value.trim() && destInput.value.trim();
      const placeholderText = hasInputs ? 'この経路に新幹線区間なし' : '発駅・着駅を入力';

      fromSelect.innerHTML = `<option value="">${placeholderText}</option>`;
      toSelect.innerHTML = `<option value="">${placeholderText}</option>`;
      fromSelect.disabled = true;
      toSelect.disabled = true;
      if (swapBtn) swapBtn.disabled = true;
      if (addBtn) addBtn.disabled = true;
      if (distEl) {
        distEl.textContent = '-';
        distEl.style.background = '#f1f5f9';
        distEl.style.borderColor = '#cbd5e1';
        distEl.style.color = '#64748b';
      }
      if (lineEl) lineEl.textContent = '';
      return;
    }

    // 候補が2駅以上ある場合はセレクトと入れ替えボタンを有効化
    fromSelect.disabled = false;
    toSelect.disabled = false;
    if (swapBtn) swapBtn.disabled = false;

    const currentFromVal = fromSelect.value;
    const currentToVal = toSelect.value;

    const currentListIds = stationList.map(s => s.id).join(',');
    const listChanged = (currentListIds !== lastStationListIds);
    lastStationListIds = currentListIds;

    // 選択肢の再構築 (駅リストが変わった場合のみ再描画してチラつき防止)
    if (listChanged || fromSelect.options.length === 0) {
      fromSelect.innerHTML = '';
      toSelect.innerHTML = '';

      stationList.forEach(st => {
        const optFrom = document.createElement('option');
        optFrom.value = st.id;
        optFrom.textContent = getStationUiName(st.id);
        fromSelect.appendChild(optFrom);

        const optTo = document.createElement('option');
        optTo.value = st.id;
        optTo.textContent = getStationUiName(st.id);
        toSelect.appendChild(optTo);
      });

      // デフォルト選択値の決定:
      const deptSt = resolveStation(document.getElementById('route-dept-input'));
      const destSt = resolveStation(document.getElementById('route-dest-input'));
      const preset = determineDefaultPreset(stationList, deptSt, destSt);

      if (preset) {
        fromSelect.value = preset.from.id;
        toSelect.value = preset.to.id;
      } else if (stationList.length >= 2) {
        fromSelect.value = stationList[0].id;
        toSelect.value = stationList[stationList.length - 1].id;
      }
    } else {
      if (currentFromVal && stationList.some(s => s.id === currentFromVal)) {
        fromSelect.value = currentFromVal;
      }
      if (currentToVal && stationList.some(s => s.id === currentToVal)) {
        toSelect.value = currentToVal;
      }
    }

    refreshShinkansenSelectorDistance();
  }

  // 選択中新幹線区間の営業キロ・路線名をリアルタイム再計算
  function refreshShinkansenSelectorDistance() {
    const fromSelect = document.getElementById('shinkansen-from-select');
    const toSelect = document.getElementById('shinkansen-to-select');
    const distEl = document.getElementById('shinkansen-select-dist');
    const lineEl = document.getElementById('shinkansen-select-line');
    const addBtn = document.getElementById('btn-add-shinkansen-select');
    if (!fromSelect || !toSelect || !distEl || !lineEl || !addBtn) return;

    if (fromSelect.disabled || toSelect.disabled) {
      addBtn.disabled = true;
      return;
    }

    const fromId = fromSelect.value;
    const toId = toSelect.value;

    if (!fromId || !toId || fromId === toId) {
      distEl.textContent = '0.0km';
      distEl.style.background = '#f1f5f9';
      distEl.style.borderColor = '#cbd5e1';
      distEl.style.color = '#64748b';
      lineEl.textContent = fromId === toId ? '(同一駅)' : '';
      addBtn.disabled = true;
      return;
    }

    const distInfo = calcShinkansenDistance(fromId, toId);
    if (distInfo && distInfo.km > 0) {
      distEl.textContent = `${distInfo.km}km`;
      distEl.style.background = '#e0f2fe';
      distEl.style.borderColor = '#bae6fd';
      distEl.style.color = '#0284c7';
      lineEl.textContent = distInfo.line || '新幹線';
      addBtn.disabled = false;
    } else {
      distEl.textContent = '-(km)';
      distEl.style.background = '#fef2f2';
      distEl.style.borderColor = '#fecaca';
      distEl.style.color = '#ef4444';
      lineEl.textContent = '(直通・接続新幹線なし)';
      addBtn.disabled = true;
    }
  }

  // 互換性ブリッジ (他所からの updateShinkansenCandidateChips 呼び出しを新セレクタへ接続)
  function updateShinkansenCandidateChips() {
    updateShinkansenSelectors();
  }

  function renderShinkansenSegmentsList() {
    const listEl = document.getElementById('shinkansen-segments-list');
    if (!listEl) return;
    listEl.innerHTML = '';
    const segs = ROUTE_STATE.shinkansenSegments || [];
    if (segs.length === 0) {
      listEl.style.display = 'none';
      return;
    }
    listEl.style.display = 'flex';
    segs.forEach((seg, idx) => {
      const tag = document.createElement('span');
      tag.className = 'shinkansen-seg-tag';
      tag.innerHTML = `
        <span>🚄 ${escapeHtml(seg.fromName)} → ${escapeHtml(seg.toName)}</span>
        <button type="button" class="btn-swap-seg" aria-label="向き反転" title="乗車駅と降車駅の向きを反転">⇄</button>
        <button type="button" class="btn-del-seg" aria-label="削除" title="削除">✕</button>
      `;
      tag.querySelector('.btn-swap-seg').addEventListener('click', (e) => {
        e.stopPropagation();
        swapShinkansenSegment(idx);
      });
      tag.querySelector('.btn-del-seg').addEventListener('click', (e) => {
        e.stopPropagation();
        removeShinkansenSegment(idx);
      });
      listEl.appendChild(tag);
    });
  }

  function initRouteEngineUI() {
    if (!window.JR_ROUTE_ENGINE) {
      console.warn('JR_ROUTE_ENGINE is not loaded.');
      return;
    }

    // グラフ構築 (STATIONS と LINES から)
    ROUTE_ENGINE_GRAPH = window.JR_ROUTE_ENGINE.buildGraph(STATIONS, LINES);

    // ヘッダーのトグルボタン
    const toggleBtn = document.getElementById('btn-toggle-route');
    const closeBtn = document.getElementById('btn-close-route');

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        toggleRoutePanel();
      });
    }

    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        const panel = document.getElementById('route-panel');
        if (panel && panel.classList.contains('is-editing') && panel.classList.contains('has-result')) {
          restoreRouteSheetHalfNoFlicker();
          return;
        }
        toggleRoutePanel(false);
      });
    }

    // 発駅入力サジェスト
    const deptInput = document.getElementById('route-dept-input');
    const deptSuggest = document.getElementById('route-dept-suggest');
    const deptRow = document.querySelector('.route-input-row.dept-row');
    if (deptRow) setupStationRowDragAndDrop(deptRow);
    if (deptInput) {
      attachStationGhostOverlay(deptInput);
      deptInput.addEventListener('input', () => syncInputClearButton(deptInput));
    }
    setupStationSuggest(deptInput, deptSuggest, (st) => {
      setStationInputValue(deptInput, st);
      updateShinkansenCandidateChips();
      markInputChanged();
    }, null, { showFavoriteWhenEmpty: true });

    // 着駅入力サジェスト (同名駅は発駅からの直線距離を優先)
    const destInput = document.getElementById('route-dest-input');
    const destSuggest = document.getElementById('route-dest-suggest');
    const destRow = document.querySelector('.route-input-row.dest-row');
    if (destRow) setupStationRowDragAndDrop(destRow);
    if (destInput) {
      attachStationGhostOverlay(destInput);
      destInput.addEventListener('input', () => syncInputClearButton(destInput));
    }
    setupStationSuggest(destInput, destSuggest, (st) => {
      setStationInputValue(destInput, st);
      updateShinkansenCandidateChips();
      markInputChanged();
    }, () => getDeptStation(), { showFavoriteWhenEmpty: true });

    syncAllInputClearButtons();

    // 発着駅入れ替えボタン (⇅)
    const swapStationsBtn = document.getElementById('btn-swap-stations');
    if (swapStationsBtn && deptInput && destInput) {
      swapStationsBtn.addEventListener('click', () => {
        swapStationInputs(deptInput, destInput);
        const viaContainer = document.getElementById('route-via-container');
        if (viaContainer) {
          const viaRows = Array.from(viaContainer.querySelectorAll('.route-input-row.via-row'));
          if (viaRows.length >= 2) {
            viaRows.reverse().forEach(row => viaContainer.appendChild(row));
          }
        }
        updateViaStationNumbers();
        syncAllInputClearButtons();
        updateShinkansenCandidateChips();
        markInputChanged();
      });
    }

    // 発着駅同一ボタン (一周)
    const sameStationsBtn = document.getElementById('btn-same-stations');
    if (sameStationsBtn && deptInput && destInput) {
      sameStationsBtn.addEventListener('click', () => {
        const deptVal = deptInput.value.trim();
        const deptId = deptInput.getAttribute('data-id');
        const destVal = destInput.value.trim();
        const destId = destInput.getAttribute('data-id');

        if (deptId || deptVal) {
          // 1. 発駅が選択済みなら着駅にコピー
          const targetSt = (deptId && typeof STATIONS !== 'undefined' && STATIONS[deptId])
            ? STATIONS[deptId]
            : (typeof STATIONS !== 'undefined' ? Object.values(STATIONS).find(s => s.name === deptVal) : null);
          if (targetSt) {
            setStationInputValue(destInput, targetSt);
          } else {
            destInput.value = deptInput.value;
            if (deptId) {
              destInput.setAttribute('data-id', deptId);
            } else {
              destInput.removeAttribute('data-id');
            }
          }
        } else if (destId || destVal) {
          // 2. 発駅が空で着駅だけ選択済みなら発駅に着駅をコピー
          const targetSt = (destId && typeof STATIONS !== 'undefined' && STATIONS[destId])
            ? STATIONS[destId]
            : (typeof STATIONS !== 'undefined' ? Object.values(STATIONS).find(s => s.name === destVal) : null);
          if (targetSt) {
            setStationInputValue(deptInput, targetSt);
          } else {
            deptInput.value = destInput.value;
            if (destId) {
              deptInput.setAttribute('data-id', destId);
            } else {
              deptInput.removeAttribute('data-id');
            }
          }
        } else {
          // 3. どちらも空のときは発駅へフォーカス
          deptInput.focus();
          return;
        }

        markInputChanged();
        updateShinkansenCandidateChips();

        // 4. コピー完了後、もし経由駅がまだ1つも入力されていなければ最初の経由駅入力欄へ focus
        const viaInputs = document.querySelectorAll('.route-via-input');
        let focusedVia = false;
        for (let i = 0; i < viaInputs.length; i++) {
          if (!viaInputs[i].value.trim()) {
            viaInputs[i].focus();
            focusedVia = true;
            break;
          }
        }
        if (!focusedVia) {
          if (viaInputs.length === 0) {
            const addViaBtn = document.getElementById('btn-add-via-field');
            if (addViaBtn) addViaBtn.click();
          } else {
            viaInputs[0].focus();
          }
        }
      });
    }

    // 各入力フィールドのクリアボタン (✕)
    document.querySelectorAll('.btn-input-clear').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-target');
        const targetInput = document.getElementById(targetId);
        if (targetInput) {
          clearStationInputValue(targetInput);
          targetInput.focus();
          updateShinkansenCandidateChips();
          markInputChanged();
        }
      });
    });

    // 経由駅追加ボタン (＋ 経由駅追加: クリックまたは Enter/Space で追加し即フォーカス)
    const addViaBtn = document.getElementById('btn-add-via-field');
    if (addViaBtn) {
      const handleAddVia = (e) => {
        if (e && e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        if (e) e.preventDefault();
        const newRow = addViaStationRow();
        markInputChanged();
        if (newRow) {
          const inp = newRow.querySelector('.route-via-input');
          if (inp) inp.focus();
        }
      };
      addViaBtn.addEventListener('click', handleAddVia);
      addViaBtn.addEventListener('keydown', handleAddVia);
    }

    // 探索モード切り替えボタン (経路検索 / 最安きっぷ)
    // ※クリック時は即時計算せず、モード切り替えのみ行う
    const modeBtns = document.querySelectorAll('.route-mode-btn');
    modeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode') || 'route';
        updateRouteModeUI(mode);
      });
    });

    // 経路検索モード専用: 一筆書き（重複なし）チェックボックス
    const chkRequireOneWay = document.getElementById('chk-require-oneway');
    if (chkRequireOneWay) {
      chkRequireOneWay.addEventListener('change', (e) => {
        ROUTE_STATE.requireOneWay = e.target.checked;
        markInputChanged();
      });
    }

    // 重複時ガイドバー: 最安きっぷで分割計算 → ボタン
    const overlapToCheapestBtn = document.getElementById('btn-overlap-to-cheapest');
    if (overlapToCheapestBtn) {
      overlapToCheapestBtn.addEventListener('click', () => {
        const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
        if (!baseRes || !baseRes.deptId) return;

        const isSameDeptDest = (baseRes.deptId === baseRes.destId);
        const viaIds = Array.isArray(baseRes.viaIds) ? baseRes.viaIds.slice() : [];
        const hadShinkansenSegs = (ROUTE_STATE.shinkansenSegments && ROUTE_STATE.shinkansenSegments.length > 0);

        // 訪問順おまかせ: OFF、発着同一なら周遊ON / 発着異なれば周遊OFF
        ROUTE_STATE.cheapestAutoOrder = false;
        const chkAutoOrder = document.getElementById('chk-cheapest-auto-order');
        if (chkAutoOrder) chkAutoOrder.checked = false;

        ROUTE_STATE.cheapestReturn = isSameDeptDest;
        const chkReturn = document.getElementById('chk-cheapest-return');
        if (chkReturn) chkReturn.checked = isSameDeptDest;

        if (hadShinkansenSegs) {
          ROUTE_STATE.useShinkansen = true;
          const shChk = document.getElementById('chk-use-shinkansen');
          if (shChk) shChk.checked = true;
          showToast('特定区間の新幹線指定は解除し、自動最適化します', 2600);
        }

        // 発駅・経由駅（行きたい駅）・着駅を確実に維持
        const deptInput = document.getElementById('route-dept-input');
        if (deptInput && STATIONS[baseRes.deptId]) {
          setStationInputValue(deptInput, STATIONS[baseRes.deptId]);
        }

        const viaContainer = document.getElementById('route-via-container');
        if (viaContainer) {
          viaContainer.innerHTML = '';
          viaIds.forEach(vId => {
            if (STATIONS[vId]) addViaStationRow(STATIONS[vId]);
          });
        }

        const destInput = document.getElementById('route-dest-input');
        if (destInput) {
          if (isSameDeptDest) {
            clearStationInputValue(destInput);
          } else if (baseRes.destId && STATIONS[baseRes.destId]) {
            setStationInputValue(destInput, STATIONS[baseRes.destId]);
          }
        }

        updateRouteModeUI('cheapest', { skipReturnAutoDetect: true });
        executeRouteSearch();
      });
    }

    // 最安きっぷ専用オプションのイベント
    const chkCheapestReturn = document.getElementById('chk-cheapest-return');
    if (chkCheapestReturn) {
      chkCheapestReturn.addEventListener('change', (e) => {
        ROUTE_STATE.cheapestReturn = e.target.checked;
        const destRow = document.querySelector('.route-input-row.dest-row');
        const swapRow = document.querySelector('.route-swap-row');
        const destInput = document.getElementById('route-dest-input');
        const viaContainer = document.getElementById('route-via-container');

        if (ROUTE_STATE.cheapestReturn) {
          // OFF -> ON: 着駅を行きたい駅へ自動移動（重複防止）
          if (destInput) {
            const destId = destInput.getAttribute('data-id');
            const destVal = destInput.value.trim();
            const destSt = (destId && typeof STATIONS !== 'undefined' && STATIONS[destId])
              ? STATIONS[destId]
              : (destVal && typeof STATIONS !== 'undefined' ? Object.values(STATIONS).find(s => s.name === destVal) : null);

            if (destSt || destVal) {
              const currentViaRows = viaContainer ? Array.from(viaContainer.querySelectorAll('.route-input-row.via-row')) : [];
              const alreadyExists = currentViaRows.some(r => {
                const inp = r.querySelector('.route-station-input');
                if (!inp) return false;
                if (destSt && inp.getAttribute('data-id') === destSt.id) return true;
                if (inp.value.trim() === destVal) return true;
                return false;
              });

              if (!alreadyExists) {
                let emptyRow = currentViaRows.find(r => {
                  const inp = r.querySelector('.route-station-input');
                  return inp && !inp.getAttribute('data-id') && !inp.value.trim();
                });
                if (emptyRow) {
                  const targetInp = emptyRow.querySelector('.route-station-input');
                  if (destSt) setStationInputValue(targetInp, destSt);
                  else targetInp.value = destVal;
                } else {
                  addViaStationRow(destSt || destVal);
                }
              }
            }
            clearStationInputValue(destInput);
          }

          if (destRow) destRow.style.display = 'none';
          if (swapRow) swapRow.style.display = 'none';
        } else {
          // ON -> OFF: 着駅行を表示し、行きたい駅の最初を入力済み駅を着駅へ移動
          if (destRow) destRow.style.display = 'flex';
          if (swapRow) swapRow.style.display = 'flex';

          const currentViaRows = viaContainer ? Array.from(viaContainer.querySelectorAll('.route-input-row.via-row')) : [];
          const firstFilledRow = currentViaRows.find(r => {
            const inp = r.querySelector('.route-station-input');
            return inp && (inp.getAttribute('data-id') || inp.value.trim());
          });

          if (firstFilledRow && destInput) {
            const inp = firstFilledRow.querySelector('.route-station-input');
            const fId = inp.getAttribute('data-id');
            const fVal = inp.value.trim();
            const fSt = (fId && typeof STATIONS !== 'undefined' && STATIONS[fId])
              ? STATIONS[fId]
              : (fVal && typeof STATIONS !== 'undefined' ? Object.values(STATIONS).find(s => s.name === fVal) : null);
            if (fSt) {
              setStationInputValue(destInput, fSt);
            } else {
              destInput.value = fVal;
              destInput.removeAttribute('data-id');
            }
            viaContainer.removeChild(firstFilledRow);
          } else {
            if (destInput) clearStationInputValue(destInput);
          }
        }

        updateViaStationNumbers();
        syncAllInputClearButtons();
        updateShinkansenCandidateChips();
        markInputChanged();

        // 駅詳細シートの着駅ボタン連動
        updateSheetRouteActionButtons();
      });
    }

    const chkCheapestAutoOrder = document.getElementById('chk-cheapest-auto-order');
    if (chkCheapestAutoOrder) {
      chkCheapestAutoOrder.addEventListener('change', (e) => {
        ROUTE_STATE.cheapestAutoOrder = e.target.checked;
        markInputChanged();
      });
    }

    const chkCheapestPreferStopover = document.getElementById('chk-cheapest-prefer-stopover');
    if (chkCheapestPreferStopover) {
      chkCheapestPreferStopover.addEventListener('change', (e) => {
        ROUTE_STATE.cheapestPreferStopover = e.target.checked;
        markInputChanged();
      });
    }

    // 新幹線利用チェックボックス
    const shinkansenChk = document.getElementById('chk-use-shinkansen');
    if (shinkansenChk) {
      shinkansenChk.addEventListener('change', (e) => {
        ROUTE_STATE.useShinkansen = e.target.checked;
        markInputChanged();
      });
    }

    // 地図クリックで駅追加チェックボックス
    const mapPickChk = document.getElementById('chk-map-pick-mode');
    if (mapPickChk) {
      mapPickChk.addEventListener('change', (e) => {
        setMapPickMode(e.target.checked);
      });
    }
    const exitMapPickBtn = document.getElementById('btn-exit-map-pick');
    if (exitMapPickBtn) {
      exitMapPickBtn.addEventListener('click', () => {
        if (REACH_STATE.mapPickMode) setReachMapPickMode(false);
        if (ROUTE_STATE.mapPickMode) setMapPickMode(false);
      });
    }
    const staleBanner = document.getElementById('route-stale-banner');
    if (staleBanner) {
      staleBanner.addEventListener('click', (e) => {
        if (e.target && e.target.closest && e.target.closest('#btn-recalc-stale')) return;
        executeRouteSearch();
      });
    }

    // 特定区間新幹線指定パネルのトグル
    const toggleShinkansenSegsBtn = document.getElementById('btn-toggle-shinkansen-segments');
    const shinkansenSegsPanel = document.getElementById('shinkansen-segments-panel');
    if (toggleShinkansenSegsBtn && shinkansenSegsPanel) {
      toggleShinkansenSegsBtn.addEventListener('click', () => {
        const isOpen = shinkansenSegsPanel.style.display !== 'none';
        shinkansenSegsPanel.style.display = isOpen ? 'none' : 'flex';
        toggleShinkansenSegsBtn.textContent = isOpen ? '特定区間新幹線指定 ▼' : '特定区間新幹線指定 ▲';
        if (!isOpen) {
          updateShinkansenSelectors();
        }
      });
    }

    // 新幹線区間の乗車駅・降車駅サジェスト
    const shFromInput = document.getElementById('shinkansen-from-input');
    const shFromSuggest = document.getElementById('shinkansen-from-suggest');
    const shToInput = document.getElementById('shinkansen-to-input');
    const shToSuggest = document.getElementById('shinkansen-to-suggest');
    if (shFromInput) attachStationGhostOverlay(shFromInput);
    if (shToInput) attachStationGhostOverlay(shToInput);
    if (shFromInput && shFromSuggest) {
      setupStationSuggest(shFromInput, shFromSuggest, (st) => {
        setStationInputValue(shFromInput, st);
        markInputChanged();
      }, () => getDeptStation(), {
        onEnterAfterSelect: () => {
          if (shToInput) shToInput.focus();
        }
      });
    }
    if (shToInput && shToSuggest) {
      setupStationSuggest(shToInput, shToSuggest, (st) => {
        setStationInputValue(shToInput, st);
        markInputChanged();
      }, () => getDeptStation(), {
        onEnterAfterSelect: () => {
          const addSegBtn = document.getElementById('btn-add-shinkansen-seg');
          const hasFrom = !!(shFromInput && (shFromInput.getAttribute('data-id') || shFromInput.value.trim()));
          const hasTo = !!(shToInput && (shToInput.getAttribute('data-id') || shToInput.value.trim()));
          if (hasFrom && hasTo && addSegBtn) {
            addSegBtn.click();
          } else if (!hasFrom && shFromInput) {
            shFromInput.focus();
          }
        }
      });
    }

    // 新幹線区間の乗車駅・降車駅入れ替えボタン (⇄)
    const swapShInputsBtn = document.getElementById('btn-swap-shinkansen-inputs');
    if (swapShInputsBtn && shFromInput && shToInput) {
      swapShInputsBtn.addEventListener('click', () => {
        swapStationInputs(shFromInput, shToInput);
        markInputChanged();
        shFromInput.focus();
      });
    }

    // 新幹線区間セレクタ連動
    const shFromSelect = document.getElementById('shinkansen-from-select');
    const shToSelect = document.getElementById('shinkansen-to-select');
    const swapShSelectBtn = document.getElementById('btn-swap-shinkansen-select');
    const addShSelectBtn = document.getElementById('btn-add-shinkansen-select');

    if (shFromSelect) {
      shFromSelect.addEventListener('change', () => {
        refreshShinkansenSelectorDistance();
      });
    }
    if (shToSelect) {
      shToSelect.addEventListener('change', () => {
        refreshShinkansenSelectorDistance();
      });
    }
    if (swapShSelectBtn) {
      swapShSelectBtn.addEventListener('click', () => {
        if (!shFromSelect || !shToSelect) return;
        const temp = shFromSelect.value;
        shFromSelect.value = shToSelect.value;
        shToSelect.value = temp;
        refreshShinkansenSelectorDistance();
      });
    }
    if (addShSelectBtn) {
      addShSelectBtn.addEventListener('click', () => {
        if (!shFromSelect || !shToSelect) return;
        const fromSt = STATIONS[shFromSelect.value];
        const toSt = STATIONS[shToSelect.value];
        if (!fromSt || !toSt) {
          showRouteError('乗車駅と降車駅を選択してください。');
          return;
        }
        if (fromSt.id === toSt.id) {
          showRouteError('乗車駅と降車駅は別の駅を指定してください。');
          return;
        }
        addShinkansenSegment(fromSt, toSt);
      });
    }

    // 新幹線区間手動追加ボタン
    const addShSegBtn = document.getElementById('btn-add-shinkansen-seg');
    if (addShSegBtn) {
      addShSegBtn.addEventListener('click', () => {
        const deptSt = getDeptStation();
        const fromSt = resolveStation(shFromInput, deptSt);
        const toSt = resolveStation(shToInput, deptSt);
        if (!fromSt || !toSt) {
          showRouteError('新幹線の乗車駅と降車駅を両方入力してください。');
          return;
        }
        if (fromSt.id === toSt.id) {
          showRouteError('新幹線の乗車駅と降車駅は別の駅を指定してください。');
          return;
        }
        addShinkansenSegment(fromSt, toSt);
        clearStationInputValue(shFromInput);
        clearStationInputValue(shToInput);
        markInputChanged();
      });
    }

    // 同額エリア表示トグルボタン
    const sameFareBtn = document.getElementById('btn-toggle-same-fare-area');
    if (sameFareBtn) {
      sameFareBtn.addEventListener('click', () => {
        toggleSameFareAreaOverlay();
      });
    }

    // 経路探索ボタン
    const searchBtn = document.getElementById('btn-search-route');
    if (searchBtn) {
      searchBtn.addEventListener('click', () => {
        executeRouteSearch();
      });
    }

    // クリアボタン
    const clearBtn = document.getElementById('btn-clear-route');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearRouteEngineUI();
      });
    }

    // 運賃種別切り替えボタン (大人 / 小児 / 学割)
    const fareBtns = document.querySelectorAll('.fare-type-btn');
    fareBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        fareBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        ROUTE_STATE.currentFareType = btn.getAttribute('data-type') || 'adult';
        resetSameFareAreaOverlay();
        if (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestPlanResult) {
          executeRouteSearch();
        } else if (ROUTE_STATE.searchMode === 'route' && (ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult)) {
          const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
          ROUTE_STATE.allSplitsResult = null;
          ROUTE_STATE.splitModalManualCache.clear();
          if (ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0) {
            recomputeWithStopoverConstraint(baseRes);
          } else if (ROUTE_STATE.appliedSplitPlan) {
            recalcAppliedSplitForFareType(baseRes);
          } else {
            renderMarsTicket(baseRes);
          }
          if (ROUTE_STATE.splitModalOpen) {
            renderSplitModalHeader();
            if (ROUTE_STATE.splitModalTab === 'auto') renderSplitModalAutoTab();
            else renderSplitModalManualTab();
          }
          syncRouteToUrl(baseRes);
        } else if (ROUTE_STATE.lastResult) {
          renderMarsTicket(ROUTE_STATE.lastResult);
          syncRouteToUrl(ROUTE_STATE.lastResult);
        }
      });
    });

    // 乗車日日付入力
    const dateInput = document.getElementById('ticket-date-input');
    if (dateInput) {
      dateInput.value = ROUTE_STATE.ticketDate;
      dateInput.addEventListener('change', (e) => {
        ROUTE_STATE.ticketDate = e.target.value || getLocalISODate();
        if (ROUTE_STATE.lastResult) {
          renderMarsTicket(ROUTE_STATE.lastResult);
        }
      });
    }


    // 券面テキストコピーボタン
    const copyBtn = document.getElementById('btn-copy-ticket');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        if (!ROUTE_STATE.lastResult) return;
        const text = buildTicketCopyText(ROUTE_STATE.lastResult);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            showCopyToast('コピー完了');
          }).catch(() => {
            copyFallback(text, copyBtn);
            showCopyToast('コピー完了');
          });
        } else {
          copyFallback(text, copyBtn);
          showCopyToast('コピー完了');
        }
      });
    }

    // 複数枚まとめて「窓口メモ」コピーボタン
    const copyMultiBtn = document.getElementById('btn-copy-multi-ticket');
    if (copyMultiBtn) {
      copyMultiBtn.addEventListener('click', () => {
        const text = buildMultiTicketCopyText();
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => {
            showCopyToast('全切符のメモをコピーしました');
          }).catch(() => {
            copyFallback(text, copyMultiBtn);
            showCopyToast('全切符のメモをコピーしました');
          });
        } else {
          copyFallback(text, copyMultiBtn);
          showCopyToast('全切符のメモをコピーしました');
        }
      });
    }

    // URL共有ボタン
    const shareBtn = document.getElementById('btn-share-route');
    if (shareBtn) {
      shareBtn.addEventListener('click', () => {
        const url = window.location.href;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(url).then(() => {
            showCopyToast('URLをコピーしました');
          }).catch(() => {
            copyFallback(url, shareBtn);
            showCopyToast('URLをコピーしました');
          });
        } else {
          copyFallback(url, shareBtn);
          showCopyToast('URLをコピーしました');
        }
      });
    }

    // マルス券面画像保存 (PNG) ボタン
    const savePngBtn = document.getElementById('btn-save-ticket-png');
    if (savePngBtn) {
      savePngBtn.addEventListener('click', () => {
        if (!ROUTE_STATE.lastResult) return;
        exportMarsTicketPng(ROUTE_STATE.lastResult);
      });
    }

    // お気に入り保存ボタン & モーダル操作
    setupFavoriteModalEvents();

    // 分割・区切り比較モーダル操作
    setupSplitCompareModalEvents();

    // 履歴消去ボタン
    const clearHistoryBtn = document.getElementById('btn-clear-history');
    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener('click', () => {
        clearAllHistory();
      });
    }

    // 初期お気に入り・履歴描画
    renderRouteFavorites();
    renderRouteHistory();

    // 駅詳細シート内のアクションボタン (発駅設定 / 経由追加 / 着駅設定)
    function prepareRoutePanelForStationAction() {
      closeStationSheet({ skipRouteResume: true });
      const panel = document.getElementById('route-panel');
      if (panel) {
        panel.classList.remove('is-suspended');
        delete panel.dataset.suspendedSnap;
        panel.dataset.actionEditing = 'true';
        if (panel.classList.contains('has-result')) {
          panel.classList.add('is-editing');
          panel.style.transform = '';
          panel.style.transition = '';
        }
      }
      toggleRoutePanel(true);
    }

    const setDeptBtn = document.getElementById('btn-set-dept');
    if (setDeptBtn) {
      setDeptBtn.addEventListener('click', () => {
        if (!STATE.selectedStationId) return;
        const st = STATIONS[STATE.selectedStationId];
        if (!st) return;
        setStationInputValue(deptInput, st);
        markInputChanged();
        prepareRoutePanelForStationAction();
      });
    }

    const addViaActionBtn = document.getElementById('btn-add-via');
    if (addViaActionBtn) {
      addViaActionBtn.addEventListener('click', () => {
        if (!STATE.selectedStationId) return;
        const st = STATIONS[STATE.selectedStationId];
        if (!st) return;
        if (isReachMapActive() && REACH_STATE.originId && deptInput && !deptInput.value.trim() && !deptInput.getAttribute('data-id')) {
          const originSt = STATIONS[REACH_STATE.originId];
          if (originSt) setStationInputValue(deptInput, originSt);
        }
        addViaStationRow(st);
        markInputChanged();
        prepareRoutePanelForStationAction();
      });
    }

    const setDestBtn = document.getElementById('btn-set-dest');
    if (setDestBtn) {
      setDestBtn.addEventListener('click', () => {
        if (!STATE.selectedStationId) return;
        const st = STATIONS[STATE.selectedStationId];
        if (!st) return;
        if (isReachMapActive() && REACH_STATE.originId && deptInput && !deptInput.value.trim() && !deptInput.getAttribute('data-id')) {
          const originSt = STATIONS[REACH_STATE.originId];
          if (originSt) setStationInputValue(deptInput, originSt);
        }
        setStationInputValue(destInput, st);
        markInputChanged();
        prepareRoutePanelForStationAction();
      });
    }

    const openReachFromSheetBtn = document.getElementById('btn-open-reach-from-sheet');
    if (openReachFromSheetBtn) {
      openReachFromSheetBtn.addEventListener('click', () => {
        if (!STATE.selectedStationId) return;
        const st = STATIONS[STATE.selectedStationId];
        if (!st) return;
        closeStationSheet({ skipRouteResume: true });
        toggleReachPanel(true);
        setReachOriginStation(st, { pan: false });
      });
    }

    const toggleFavStationBtn = document.getElementById('btn-toggle-favorite-station');
    if (toggleFavStationBtn) {
      toggleFavStationBtn.addEventListener('click', () => {
        if (!STATE.selectedStationId) return;
        const st = STATIONS[STATE.selectedStationId];
        if (!st) return;
        const curFav = loadFavoriteStation();
        if (curFav && curFav.id === st.id) {
          clearFavoriteStation();
        } else {
          saveFavoriteStation(st);
        }
      });
    }
  }

  function copyFallback(text, copyBtn) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      const originalText = copyBtn.textContent;
      copyBtn.textContent = 'コピー済';
      setTimeout(() => {
        copyBtn.textContent = originalText;
      }, 1500);
    } catch (e) {
      console.warn('Copy failed', e);
    }
    document.body.removeChild(ta);
  }

  // 特定都区市内・山手線内シンボルマップ
  const ZONE_SYMBOL_MAP = {
    '東京山手線内': { char: '山', type: 'yamanote' },
    '東京都区内': { char: '区', type: 'city' },
    '横浜市内': { char: '浜', type: 'city' },
    '名古屋市内': { char: '名', type: 'city' },
    '京都市内': { char: '京', type: 'city' },
    '大阪市内': { char: '阪', type: 'city' },
    '神戸市内': { char: '神', type: 'city' },
    '広島市内': { char: '広', type: 'city' },
    '北九州市内': { char: '九', type: 'city' },
    '福岡市内': { char: '福', type: 'city' },
    '仙台市内': { char: '仙', type: 'city' },
    '札幌市内': { char: '札', type: 'city' }
  };

  function formatStationHtml(name, isZone) {
    const safeName = escapeHtml(name);
    if (isZone && ZONE_SYMBOL_MAP[name]) {
      const zm = ZONE_SYMBOL_MAP[name];
      return `<span class="zone-symbol-badge ${escapeHtml(zm.type)}">${escapeHtml(zm.char)}</span>${safeName}`;
    }
    const raw = String(name == null ? '' : name);
    const hasBrackets = raw.includes('(') || raw.includes(')') || raw.includes('（') || raw.includes('）');
    if (!hasBrackets && raw.length >= 2 && raw.length <= 4) {
      const chars = Array.from(raw).map(c => `<span class="st-char">${escapeHtml(c)}</span>`).join('');
      return `<span class="station-chars-spread len-${raw.length}">${chars}</span>`;
    }
    return safeName;
  }

  function formatStationText(name, isZone) {
    if (isZone && ZONE_SYMBOL_MAP[name]) {
      const zm = ZONE_SYMBOL_MAP[name];
      return `[${zm.char}]${name}`;
    }
    return name;
  }

  // =======================================================
  // 12桁幹在識別記号 (rules-mars-ui.js 単一真実源へ委譲)
  // =======================================================
  function buildKanZaiMark(result) {
    const linesData = (typeof LINES !== 'undefined' && Array.isArray(LINES) && LINES.length > 0)
      ? LINES
      : (typeof window !== 'undefined' && window.JR_LINES ? window.JR_LINES : []);
    const fn = (typeof window !== 'undefined' && window.JR_FARE_RULES_DATA && typeof window.JR_FARE_RULES_DATA.buildKanZaiMark === 'function')
      ? window.JR_FARE_RULES_DATA.buildKanZaiMark
      : null;
    return fn ? fn(result, linesData) : '';
  }

  // JR 6社別地紋記号
  const MARS_COMPANY_MARKS = {
    east: 'E',
    central: 'C',
    west: 'W',
    hokkaido: '北',
    shikoku: 'S',
    kyushu: 'K'
  };
  const marsJimonCache = {};

  function getMarsJimonDataUri(companyKey) {
    const key = MARS_COMPANY_MARKS[companyKey] ? companyKey : 'east';
    if (marsJimonCache[key]) return marsJimonCache[key];
    const mark = MARS_COMPANY_MARKS[key];
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="24" viewBox="0 0 36 24">' +
      '<path d="M0 6 Q9 0 18 6 T36 6 M0 18 Q9 12 18 18 T36 18 M0 12 Q9 6 18 12 T36 12 M0 0 L36 24 M0 24 L36 0" fill="none" stroke="rgba(120, 165, 148, 0.35)" stroke-width="0.6"/>' +
      '<text x="9" y="8.5" font-family="\'Noto Sans JP\', -apple-system, sans-serif" font-weight="900" font-size="5" fill="rgba(120, 165, 148, 0.40)" text-anchor="middle">JR</text>' +
      '<text x="27" y="20.5" font-family="\'Noto Sans JP\', -apple-system, sans-serif" font-weight="900" font-size="5" fill="rgba(120, 165, 148, 0.40)" text-anchor="middle">' + mark + '</text>' +
      '<text x="18" y="14" font-family="\'Noto Sans JP\', -apple-system, sans-serif" font-weight="900" font-size="9" fill="rgba(255, 255, 255, 0.25)" text-anchor="middle" transform="rotate(-20 18 14)">JR</text>' +
      '</svg>';
    const uri = 'data:image/svg+xml,' + encodeURIComponent(svg);
    marsJimonCache[key] = uri;
    return uri;
  }

  // マルス普通乗車券テキストコピー用のテキストを構築
  function buildTicketCopyText(result) {
    if (!result) return '';
    const fr = result.fareRules || {};
    const fareType = ROUTE_STATE.currentFareType || 'adult';
    let fareTypeName = '大人';
    let displayFare = fr.adultFare || fr.baseFare || 0;
    const isStudentEligible = fr.isStudentEligible !== undefined ? fr.isStudentEligible : ((fr.fareBasisKm || result.totalKm) > 100.0);
    if (fareType === 'child') {
      fareTypeName = '小児';
      displayFare = fr.childFare !== undefined ? fr.childFare : Math.floor(displayFare / 2 / 10) * 10;
    } else if (fareType === 'student') {
      fareTypeName = '学割';
      displayFare = (isStudentEligible && fr.studentFare !== undefined) ? fr.studentFare : (fr.adultFare || fr.baseFare || 0);
    }

    const deptMars = getStationMarsName(result.deptId || result.deptName);
    const destMars = getStationMarsName(result.destId || result.destName);
    const deptPrint = formatStationText((fr.deptZoneApplied || (fr.displayDeptName && fr.displayDeptName === '大阪・新大阪')) ? fr.displayDeptName : deptMars, fr.deptZoneApplied);
    const destPrint = formatStationText((fr.destZoneApplied || (fr.displayDestName && fr.displayDestName === '大阪・新大阪')) ? fr.displayDestName : destMars, fr.destZoneApplied);

    const act = (result.actualKm !== undefined ? result.actualKm : result.totalKm);
    const effectiveKm = (result.totalKm !== undefined ? result.totalKm : act);
    const actualKmStr = (act > effectiveKm) ? `${effectiveKm.toFixed(1)} km (実乗 ${act.toFixed(1)} km)` : `${act.toFixed(1)} km`;
    const fareKm = (fr.fareKm !== undefined ? fr.fareKm : result.totalKm).toFixed(1);
    const marsCount = fr.marsRouteCount || (result.sections ? result.sections.length : 1);
    const isMars = fr.isMarsIssuable !== false && marsCount <= 16;

    let validityStr = '';
    const dateStr = ROUTE_STATE.ticketDate || getLocalISODate();
    const [y, m, d] = dateStr.split('-').map(Number);
    const validDays = fr.validityDays || 1;
    if (fr.isSuburbanOnly || validDays === 1) {
      validityStr = `${m}月${d}日当日限り有効`;
    } else {
      const sDate = new Date(y, m - 1, d);
      const eDate = new Date(sDate);
      eDate.setDate(sDate.getDate() + validDays - 1);
      const em = eDate.getMonth() + 1;
      const ed = eDate.getDate();
      validityStr = `${m}月${d}日から${em}月${ed}日まで有効`;
    }
    let stopoverStr = '';
    if (!fr.stopoverAllowed) {
      stopoverStr = '下車前途無効';
    } else if (fr.deptZoneApplied || fr.destZoneApplied) {
      stopoverStr = '券面表示の都区市内各駅下車前途無効';
    } else {
      stopoverStr = '途中下車可能';
    }

    return [
      '======================================',
      'JR普通乗車券（片道）',
      '--------------------------------------',
      `区間：${deptPrint} → ${destPrint}`,
      `経由：${result.marsString || '(直通)'}`,
      `営業キロ：${actualKmStr}（運賃計算キロ：${fareKm} km）`,
      `有効期間：${validityStr}（${stopoverStr}）`,
      `運賃：￥${displayFare.toLocaleString()}（${fareTypeName}）`,
      `経路数：${marsCount} / 16経路（${isMars ? 'マルス発券可' : '出札補充券'}）`,
      '======================================'
    ].filter(Boolean).join('\n');
  }

  function getActiveMultiTicketPlanContext() {
    if (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestPlanResult && Array.isArray(ROUTE_STATE.cheapestPlanResult.plans)) {
      const optRes = ROUTE_STATE.cheapestPlanResult;
      const plan = optRes.plans[ROUTE_STATE.activePlanIdx || 0];
      if (!plan || !Array.isArray(plan.tickets) || plan.tickets.length === 0) return null;
      const physicalCount = plan.tickets.reduce((sum, t) => sum + (t.quantity || 1), 0);
      if (plan.tickets.length < 2 && physicalCount < 2) return null;
      return {
        tickets: plan.tickets,
        physicalCount,
        totalFare: plan.totalFare !== undefined ? plan.totalFare : plan.tickets.reduce((s, t) => s + (t.subtotalFare || t.fare || 0), 0),
        baselineFare: optRes.baselineFare,
        baselineLabel: '通常購入'
      };
    }
    if (ROUTE_STATE.searchMode === 'route' && ROUTE_STATE.appliedSplitPlan && Array.isArray(ROUTE_STATE.appliedSplitPlan.tickets)) {
      const plan = ROUTE_STATE.appliedSplitPlan;
      const physicalCount = plan.tickets.reduce((sum, t) => sum + (t.quantity || 1), 0);
      if (plan.tickets.length < 2 && physicalCount < 2) return null;
      return {
        tickets: plan.tickets,
        physicalCount,
        totalFare: plan.totalFare !== undefined ? plan.totalFare : plan.tickets.reduce((s, t) => s + (t.fare || 0), 0),
        baselineFare: plan.throughFare,
        baselineLabel: '通し'
      };
    }
    return null;
  }

  function updateMultiCopyButtonVisibility() {
    const btn = document.getElementById('btn-copy-multi-ticket');
    if (!btn) return;
    const ctx = getActiveMultiTicketPlanContext();
    btn.style.display = ctx ? 'inline-block' : 'none';
  }

  // 複数枚まとめて「窓口メモ」コピーテキスト構築
  function buildMultiTicketCopyText() {
    const ctx = getActiveMultiTicketPlanContext();
    if (!ctx) return '';

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const fareTypeLabel = getFareTypeLabel(fareType);
    const dateStr = ROUTE_STATE.ticketDate || getLocalISODate();
    const [y, m, d] = dateStr.split('-').map(Number);
    const dateLabel = (y && m && d) ? `${y}年${m}月${d}日` : dateStr;

    const lines = [
      '======================================',
      `JR普通乗車券 購入メモ（計${ctx.physicalCount}枚・${fareTypeLabel}）`,
      `乗車日：${dateLabel}`,
      '--------------------------------------'
    ];

    ctx.tickets.forEach((t, idx) => {
      const res = t.routeResult || {};
      const fr = res.fareRules || {};
      const deptMars = getStationMarsName(t.deptId || res.deptId || t.deptName || res.deptName);
      const destMars = getStationMarsName(t.destId || res.destId || t.destName || res.destName);
      const deptPrint = formatStationText(
        (fr.deptZoneApplied || (fr.displayDeptName && fr.displayDeptName === '大阪・新大阪')) ? fr.displayDeptName : deptMars,
        fr.deptZoneApplied
      );
      const destPrint = formatStationText(
        (fr.destZoneApplied || (fr.displayDestName && fr.displayDestName === '大阪・新大阪')) ? fr.displayDestName : destMars,
        fr.destZoneApplied
      );

      const numPrefix = formatCircledIndex(idx);
      const qty = t.quantity || 1;
      const qtySuffix = qty >= 2 ? ` ×${qty}枚` : '';
      lines.push(`${numPrefix} ${deptPrint} → ${destPrint}${qtySuffix}`);
      lines.push(`   経由：${res.marsString || '(直通)'}`);

      const validLabel = formatValidDaysLabel(t);
      let stopoverLabel = '下車前途無効';
      if (fr.stopoverAllowed || t.stopoverAllowed) {
        stopoverLabel = (fr.deptZoneApplied || fr.destZoneApplied)
          ? '券面表示の都区市内各駅下車前途無効'
          : '途中下車可';
      }

      const subtotal = (t.subtotalFare !== undefined ? t.subtotalFare : (t.fare !== undefined ? t.fare : 0));
      if (qty >= 2) {
        const unit = (t.unitFare !== undefined ? t.unitFare : Math.round(subtotal / qty));
        lines.push(`   運賃：￥${subtotal.toLocaleString()}（￥${unit.toLocaleString()} × ${qty}枚・${validLabel}・${stopoverLabel}）`);
      } else {
        lines.push(`   運賃：￥${subtotal.toLocaleString()}（${validLabel}・${stopoverLabel}）`);
      }

      if (t.extensionDropStation) {
        lines.push(`   ※${t.extensionDropStation}駅で下車・前途放棄`);
      }
    });

    lines.push('--------------------------------------');
    let totalLine = `合計：￥${ctx.totalFare.toLocaleString()}`;
    if (typeof ctx.baselineFare === 'number' && Number.isFinite(ctx.baselineFare) && ctx.baselineFare > 0) {
      const diff = ctx.totalFare - ctx.baselineFare;
      if (diff < 0) {
        totalLine += `（${ctx.baselineLabel} ￥${ctx.baselineFare.toLocaleString()} より ￥${Math.abs(diff).toLocaleString()} お得）`;
      } else if (diff === 0) {
        totalLine += `（${ctx.baselineLabel} ￥${ctx.baselineFare.toLocaleString()} と同額）`;
      } else {
        totalLine += `（${ctx.baselineLabel} ￥${ctx.baselineFare.toLocaleString()} より ￥${diff.toLocaleString()} 高い）`;
      }
    }
    lines.push(totalLine);
    lines.push('======================================');

    return lines.join('\n');
  }

  // 発駅・着駅スロットの長体圧縮 (236u 超過時のみ scaleX 圧縮、内側有効幅 540u & 中央矢印 x=320 固定維持)
  function fitStationSlot(el) {
    if (!el) return;
    el.style.transform = '';
    const parent = el.closest('.station-box') || el.parentElement;
    const slotWidth = parent ? parent.clientWidth : 0;
    const contentWidth = el.scrollWidth;
    if (slotWidth > 0 && contentWidth > slotWidth) {
      const ratio = slotWidth / contentWidth;
      if (ratio >= 0.52) {
        el.style.transform = `scaleX(${ratio.toFixed(3)})`;
      } else {
        const sx = 0.52;
        const sy = (ratio / 0.52).toFixed(3);
        el.style.transform = `scale(${sx}, ${sy})`;
      }
      el.style.transformOrigin = 'center center';
    }
  }

  function fitTicketRowWidth() {
    const inner = document.getElementById('ticket-stations-inner');
    if (inner) inner.style.transform = '';
    const deptName = document.getElementById('ticket-dept-name');
    const destName = document.getElementById('ticket-dest-name');
    if (deptName) fitStationSlot(deptName);
    if (destName) fitStationSlot(destName);
  }

  function fitValidityWidth() {
    const validityEl = document.getElementById('ticket-validity-text');
    if (!validityEl || validityEl.style.display === 'none' || !validityEl.textContent) return;
    validityEl.style.transform = '';
    const card = document.getElementById('mars-ticket-card');
    const fareBox = document.getElementById('ticket-fare-box');
    const cardW = card ? card.clientWidth : 0;
    if (cardW <= 0) return;
    const u = card.classList.contains('is-120mm') ? (cardW / 897.3913) : (cardW / 640);
    const leftEdge = validityEl.offsetLeft;
    const rightLimit = (fareBox && fareBox.offsetLeft > leftEdge)
      ? (fareBox.offsetLeft - 12 * u)
      : (cardW - 36 * u);
    const availableW = rightLimit - leftEdge;
    const contentW = Math.max(validityEl.scrollWidth, validityEl.offsetWidth);
    if (availableW > 0 && contentW > availableW) {
      const ratio = Math.max(0.45, availableW / contentW);
      validityEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
    }
  }

  function fitStopoverWidth() {
    const stopoverEl = document.getElementById('ticket-stopover-text');
    if (!stopoverEl || stopoverEl.style.display === 'none' || !stopoverEl.textContent) return;
    stopoverEl.style.transform = '';
    const card = document.getElementById('mars-ticket-card');
    const cardW = card ? card.clientWidth : 0;
    if (cardW <= 0) return;
    const u = card.classList.contains('is-120mm') ? (cardW / 897.3913) : (cardW / 640);
    const leftEdge = stopoverEl.offsetLeft;
    const rightLimit = cardW - 36 * u;
    const availableW = rightLimit - leftEdge;
    const contentW = stopoverEl.scrollWidth;
    if (availableW > 0 && contentW > availableW) {
      const ratio = Math.max(0.5, availableW / contentW);
      stopoverEl.style.transform = `scaleX(${ratio.toFixed(3)})`;
    }
  }

  // マルス券面「経由」全文ツールチップ制御
  function getOrCreateTicketViaTooltip() {
    let tooltip = document.getElementById('ticket-via-tooltip');
    if (!tooltip) {
      tooltip = document.createElement('div');
      tooltip.id = 'ticket-via-tooltip';
      tooltip.className = 'ticket-via-tooltip';
      document.body.appendChild(tooltip);
    }
    return tooltip;
  }

  function showTicketViaTooltip(viaRow) {
    if (!viaRow || !viaRow.classList.contains('is-truncated')) return;
    const text = viaRow.getAttribute('data-full-via');
    if (!text) return;

    const tooltip = getOrCreateTicketViaTooltip();
    tooltip.textContent = text;
    tooltip.style.display = 'block';
    tooltip.style.visibility = 'hidden';

    const rect = viaRow.getBoundingClientRect();
    const tooltipWidth = tooltip.offsetWidth;
    const tooltipHeight = tooltip.offsetHeight;

    let left = rect.left + rect.width / 2 - tooltipWidth / 2;
    left = Math.max(12, Math.min(window.innerWidth - tooltipWidth - 12, left));

    let top = rect.top - tooltipHeight - 8;
    // 画面上端に近ければ直下へ配置
    if (top < 12) {
      top = rect.bottom + 8;
    }

    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
    tooltip.style.visibility = '';
    tooltip.classList.add('is-visible');
  }

  function hideTicketViaTooltip() {
    const tooltip = document.getElementById('ticket-via-tooltip');
    if (tooltip) {
      tooltip.classList.remove('is-visible');
      tooltip.style.display = 'none';
    }
  }

  function toggleTicketViaTooltip(viaRow) {
    const tooltip = document.getElementById('ticket-via-tooltip');
    if (tooltip && tooltip.classList.contains('is-visible')) {
      hideTicketViaTooltip();
    } else {
      showTicketViaTooltip(viaRow);
    }
  }

  function setupTicketViaTooltipInteractions() {
    const viaRow = document.getElementById('ticket-via-row');
    if (!viaRow) return;

    // PC: ホバーで即時表示
    viaRow.addEventListener('mouseenter', () => {
      if (viaRow.classList.contains('is-truncated')) {
        showTicketViaTooltip(viaRow);
      }
    });
    viaRow.addEventListener('mouseleave', () => {
      hideTicketViaTooltip();
    });

    // スマホ / クリック: タップで開閉
    viaRow.addEventListener('click', (e) => {
      if (viaRow.classList.contains('is-truncated')) {
        e.stopPropagation();
        toggleTicketViaTooltip(viaRow);
      }
    });

    // 画面外タップ / クリックで閉じる
    document.addEventListener('pointerdown', (e) => {
      if (!viaRow.contains(e.target)) {
        hideTicketViaTooltip();
      }
    });

    // 親パネルスクロールやウィンドウ操作時に即座に閉じる
    const panelBody = document.querySelector('.route-panel-body');
    if (panelBody) {
      panelBody.addEventListener('scroll', hideTicketViaTooltip, { passive: true });
    }
    window.addEventListener('scroll', hideTicketViaTooltip, { passive: true });
    window.addEventListener('resize', hideTicketViaTooltip, { passive: true });
  }

  function fitTicketViaWidth(fullViaString) {
    const viaRow = document.getElementById('ticket-via-row');
    const viaTextEl = document.getElementById('ticket-via-text');
    if (!viaRow) return;

    // ネイティブ title 属性は二重表示防止のため除去
    viaRow.removeAttribute('title');
    if (viaTextEl) viaTextEl.removeAttribute('title');

    const applyViaFit = () => {
      viaRow.style.fontSize = '';
      if (!viaTextEl) return;
      viaTextEl.style.transform = '';
      viaTextEl.style.maxWidth = '';
      viaTextEl.style.overflow = '';
      viaTextEl.style.textOverflow = '';

      const rowRect = viaRow.getBoundingClientRect();
      if (rowRect.width <= 0) return;

      const textRect = viaTextEl.getBoundingClientRect();
      const availW = Math.max(0, rowRect.right - textRect.left);
      const contentW = Math.max(viaTextEl.scrollWidth, textRect.width);

      let isTruncated = false;
      if (availW > 0 && contentW > availW + 0.5) {
        const ratio = availW / contentW;
        if (ratio >= 0.55) {
          viaTextEl.style.transform = `scaleX(${ratio.toFixed(4)})`;
        } else {
          viaTextEl.style.transform = 'scaleX(0.55)';
          viaTextEl.style.maxWidth = `${(availW / 0.55).toFixed(1)}px`;
          viaTextEl.style.overflow = 'hidden';
          viaTextEl.style.textOverflow = 'ellipsis';
          isTruncated = true;
        }
      }

      if (isTruncated || (fullViaString && fullViaString !== viaTextEl.textContent)) {
        viaRow.classList.add('is-truncated');
        const rawText = fullViaString || (ROUTE_STATE.lastResult && ROUTE_STATE.lastResult.marsString) || viaTextEl.textContent || '';
        const fullVia = rawText.startsWith('経由：') ? rawText : `経由：${rawText}`;
        const overflowList = (ROUTE_STATE.lastResult && ROUTE_STATE.lastResult.fareRules && Array.isArray(ROUTE_STATE.lastResult.fareRules.marsOverflowTokens))
          ? ROUTE_STATE.lastResult.fareRules.marsOverflowTokens
          : [];
        const tooltipText = overflowList.length > 0
          ? `${fullVia}\n（印字あふれ：${overflowList.join('・')}）`
          : fullVia;
        viaRow.setAttribute('data-full-via', tooltipText);
      } else {
        viaRow.classList.remove('is-truncated');
        viaRow.removeAttribute('data-full-via');
        hideTicketViaTooltip();
      }
    };

    applyViaFit();
    // レンダリング・フォント反映後に再計測
    requestAnimationFrame(applyViaFit);
  }

  // 本格マルス券面 & 内訳カードの描画
  function renderMarsTicket(result) {
    if (!result) return;
    const fr = result.fareRules || {};
    const fareType = ROUTE_STATE.currentFareType || 'adult';

    // 0. 券サイズ（85mm / 120mm / 出札補充券）判定 & 所轄JR会社別地紋適用
    const marsCount = fr.marsRouteCount || (Array.isArray(result.marsNamesList) && result.marsNamesList.length > 0 ? result.marsNamesList.length : (result.sections ? result.sections.length : 1));
    const isMarsIssuable = fr.isMarsIssuable !== false && marsCount <= 16;
    const is120mm = isMarsIssuable && (
      fr.marsTicketSize === '120mm' ||
      (!fr.marsTicketSize && (fr.marsConnectionCodeCount || 0) >= 11)
    );

    const ticketCard = document.getElementById('mars-ticket-card');
    const ticketWrapper = ticketCard ? ticketCard.closest('.mars-ticket-wrapper') : null;
    const routePanelEl = document.getElementById('route-panel');
    if (routePanelEl) {
      routePanelEl.classList.toggle('has-120mm-ticket', is120mm);
    }
    if (ticketWrapper) {
      ticketWrapper.classList.toggle('is-120mm', is120mm);
    }
    if (ticketCard) {
      const deptSt = (typeof STATIONS !== 'undefined' && result.deptId && STATIONS[result.deptId])
        ? STATIONS[result.deptId]
        : (typeof STATIONS !== 'undefined' && result.deptName ? Object.values(STATIONS).find(s => s.name === result.deptName) : null);
      const companyKey = (typeof getTicketIssuingCompanyKey === 'function')
        ? getTicketIssuingCompanyKey(result, deptSt)
        : ((typeof getStationCompanyKey === 'function') ? getStationCompanyKey(deptSt) : 'east');
      const jimonUri = getMarsJimonDataUri(companyKey);
      ticketCard.style.setProperty('--mars-jimon-url', 'url("' + jimonUri + '")');

      // 120mmの場合のみ 120mm×57.5mm サイズへ切替（出札補充券等は85mm比のまま）
      if (is120mm) ticketCard.classList.add('is-120mm');
      else ticketCard.classList.remove('is-120mm');

      ticketCard.classList.remove('is-hojyu');
    }

    // 1. 券タイトル & 幹在識別記号
    const typeLabel = document.getElementById('ticket-type-label');
    if (typeLabel) {
      if (fr && !fr.isAvailable) {
        typeLabel.textContent = '乗車券 (発売不可)';
      } else {
        typeLabel.textContent = '乗車券';
      }
    }

    const kanzaiMark = buildKanZaiMark(result);
    const shinkansenMarkEl = document.getElementById('ticket-shinkansen-mark');
    if (shinkansenMarkEl) {
      shinkansenMarkEl.textContent = kanzaiMark;
      shinkansenMarkEl.style.display = kanzaiMark ? 'block' : 'none';
    }
    if (typeLabel) {
      if (kanzaiMark) {
        typeLabel.classList.add('no-underline');
      } else {
        typeLabel.classList.remove('no-underline');
      }
    }

    // 2. 発着駅表示（特定都区市内・山手線内ゾーン名優先、それ以外はマルス正式略号）
    const deptNameEl = document.getElementById('ticket-dept-name');
    const destNameEl = document.getElementById('ticket-dest-name');

    const displayDept = (fr.deptZoneApplied || (fr.displayDeptName && fr.displayDeptName === '大阪・新大阪')) ? fr.displayDeptName : getStationMarsName(result.deptId || result.deptName);
    const displayDest = (fr.destZoneApplied || (fr.displayDestName && fr.displayDestName === '大阪・新大阪')) ? fr.displayDestName : getStationMarsName(result.destId || result.destName);

    if (deptNameEl) deptNameEl.innerHTML = formatStationHtml(displayDept, fr.deptZoneApplied);
    if (destNameEl) destNameEl.innerHTML = formatStationHtml(displayDest, fr.destZoneApplied);
    fitTicketRowWidth();

    // 4. 経由印字（券面表示は末尾カット後の marsPrintedString、ツールチップには全文 result.marsString）
    const viaTextEl = document.getElementById('ticket-via-text');
    if (viaTextEl) {
      const printedStr = fr.marsPrintedString || result.marsString || '(直通)';
      const fullStr = result.marsString || printedStr;
      viaTextEl.textContent = printedStr;
      fitTicketViaWidth(fullStr);
    }

    // 5. 運賃計算とバッジ表示（大人・小児・学割）
    const adultFare = fr.adultFare || fr.baseFare || 0;
    const childFare = fr.childFare !== undefined ? fr.childFare : Math.floor(adultFare / 2 / 10) * 10;
    const isStudentEligible = fr.isStudentEligible !== undefined ? fr.isStudentEligible : ((fr.fareBasisKm || result.totalKm) > 100.0);
    const studentFare = isStudentEligible ? (fr.studentFare !== undefined ? fr.studentFare : Math.floor(adultFare * 0.8 / 10) * 10) : adultFare;

    let displayFare = adultFare;
    if (fareType === 'child') displayFare = childFare;
    else if (fareType === 'student') displayFare = studentFare;

    const baseFareEl = document.getElementById('ticket-base-fare');
    if (baseFareEl) {
      if (fr && !fr.isAvailable) {
        baseFareEl.textContent = '0 (発売不可)';
      } else {
        baseFareEl.textContent = displayFare.toLocaleString();
      }
    }

    const summaryFare = document.getElementById('route-summary-fare');
    if (summaryFare) {
      if (fr && !fr.isAvailable) {
        summaryFare.textContent = '発売不可';
      } else {
        summaryFare.textContent = `￥${displayFare.toLocaleString()}`;
      }
    }

    const childStamp = document.getElementById('ticket-child-stamp');
    if (childStamp) {
      childStamp.style.display = (fareType === 'child') ? 'block' : 'none';
    }

    const studentCert = document.getElementById('ticket-student-cert');
    if (studentCert) {
      studentCert.style.display = (fareType === 'student' && isStudentEligible) ? 'block' : 'none';
    }

    // 6. 有効期間・途中下車印字 (マルス券面仕様: 途中下車可能時は無印字、ゾーン適用時は「券面表示の都区市内各駅下車前途無効」、不可時は「下車前途無効」)
    const dateStr = ROUTE_STATE.ticketDate || getLocalISODate();
    const [y, m, d] = dateStr.split('-').map(Number);
    const validDays = fr.validityDays || 1;
    const validityTextEl = document.getElementById('ticket-validity-text');
    if (validityTextEl) {
      if (fr.isSuburbanOnly || validDays === 1) {
        validityTextEl.innerHTML = `<span class="v-num">${m}</span><span class="v-txt">月</span><span class="v-num">${d}</span><span class="v-txt">日当日限り有効</span>`;
      } else {
        const sDate = new Date(y, m - 1, d);
        const eDate = new Date(sDate);
        eDate.setDate(sDate.getDate() + validDays - 1);
        const em = eDate.getMonth() + 1;
        const ed = eDate.getDate();
        validityTextEl.innerHTML = `<span class="v-num">${m}</span><span class="v-txt">月</span><span class="v-num">${d}</span><span class="v-txt">日から</span><span class="v-num">${em}</span><span class="v-txt">月</span><span class="v-num">${ed}</span><span class="v-txt">日まで有効</span>`;
      }
      fitValidityWidth();
    }

    const stopoverTextEl = document.getElementById('ticket-stopover-text');
    if (stopoverTextEl) {
      if (!fr.stopoverAllowed) {
        stopoverTextEl.textContent = '下車前途無効';
        stopoverTextEl.style.display = 'block';
      } else if (fr.deptZoneApplied || fr.destZoneApplied) {
        stopoverTextEl.textContent = '券面表示の都区市内各駅下車前途無効';
        stopoverTextEl.style.display = 'block';
      } else {
        stopoverTextEl.textContent = '';
        stopoverTextEl.style.display = 'none';
      }
      fitStopoverWidth();
    }

    // 7. きっぷ詳細カード側: 例外時のみ発券区分バッジ表示（120mm券表記は出さない）
    const gateBadge = document.getElementById('ticket-gate-badge');
    if (gateBadge) {
      if (!fr.isAvailable) {
        gateBadge.textContent = '発売不可';
        gateBadge.className = 'ticket-gate-badge gate-unavailable';
        gateBadge.style.display = 'inline-block';
      } else if (!isMarsIssuable) {
        gateBadge.textContent = '出札補充券';
        gateBadge.className = 'ticket-gate-badge gate-manual';
        gateBadge.style.display = 'inline-block';
      } else {
        gateBadge.textContent = '';
        gateBadge.style.display = 'none';
      }
    }

    // 8. 券面フッター (発売日のみ)
    const issueDateEl = document.getElementById('ticket-issue-date');
    if (issueDateEl) {
      const mStr = m < 10 ? `-${m}` : `${m}`;
      const dStr = d < 10 ? `-${d}` : `${d}`;
      issueDateEl.textContent = `${y}.${mStr}.${dStr}`;
    }

    const validityBadge = document.getElementById('route-validity-badge');
    if (validityBadge) {
      if (result.isOneWayTrip) {
        validityBadge.textContent = '';
        validityBadge.style.display = 'none';
        validityBadge.onclick = null;
      } else {
        validityBadge.textContent = '※重複あり';
        validityBadge.className = 'ticket-status-badge badge-overlap';
        validityBadge.style.display = 'inline-block';
        validityBadge.style.cursor = 'pointer';
        validityBadge.title = '重複区間へズーム';
        validityBadge.onclick = () => {
          focusDuplicateSections(result);
        };
      }
    }

    // 9. きっぷ詳細・内訳カード (経由線数は16超過時のみ表示)
    const marsCountBadge = document.getElementById('ticket-mars-count-badge');
    if (marsCountBadge) {
      if (marsCount > 16) {
        marsCountBadge.textContent = `${marsCount}経路 (補充券)`;
        marsCountBadge.className = 'mars-count-pill pill-danger';
        marsCountBadge.style.display = 'inline-block';
      } else {
        marsCountBadge.textContent = '';
        marsCountBadge.style.display = 'none';
      }
    }

    const actualKmEl = document.getElementById('spec-actual-km');
    if (actualKmEl) {
      const act = result.actualKm !== undefined ? result.actualKm : result.totalKm;
      const effectiveKm = result.totalKm !== undefined ? result.totalKm : act;
      if (act > effectiveKm) {
        actualKmEl.textContent = `${effectiveKm.toFixed(1)} km (実乗 ${act.toFixed(1)} km)`;
      } else {
        actualKmEl.textContent = `${act.toFixed(1)} km`;
      }
    }

    const fareKm = fr.fareKm !== undefined ? fr.fareKm : result.totalKm;
    const fareKmEl = document.getElementById('spec-fare-km');
    if (fareKmEl) {
      fareKmEl.textContent = `${fareKm.toFixed(1)} km`;
    }

    // 路線区分（幹線 / 地方交通線）
    const linesBreakdownItem = document.getElementById('spec-lines-breakdown-item');
    const linesBreakdownEl = document.getElementById('spec-lines-breakdown');
    if (linesBreakdownItem && linesBreakdownEl) {
      linesBreakdownItem.style.display = 'flex';
      if (fr.localKm && fr.localKm > 0) {
        linesBreakdownEl.textContent = `幹線 ${(fr.trunkKm || 0).toFixed(1)}km / 地方 ${fr.localKm.toFixed(1)}km`;
      } else {
        linesBreakdownEl.textContent = '幹線のみ';
      }
    }

    // 会社別キロ
    const compKmEl = document.getElementById('spec-company-km');
    if (compKmEl) {
      const compParts = [];
      if (fr.eastKm > 0) compParts.push(`東: ${fr.eastKm.toFixed(1)}km`);
      if (fr.centralKm > 0) compParts.push(`海: ${fr.centralKm.toFixed(1)}km`);
      if (fr.westKm > 0) compParts.push(`西: ${fr.westKm.toFixed(1)}km`);
      if (fr.hokkaidoKm > 0) compParts.push(`北: ${fr.hokkaidoKm.toFixed(1)}km`);
      if (fr.shikokuKm > 0) compParts.push(`四: ${fr.shikokuKm.toFixed(1)}km`);
      if (fr.kyushuKm > 0) compParts.push(`九: ${fr.kyushuKm.toFixed(1)}km`);
      compKmEl.textContent = compParts.length > 0 ? compParts.join(' / ') : '-';
    }

    // 適用特例タグ群 (券面や内訳で既に自明な情報は出さず、特例のみ簡潔に表示)
    const ruleTagsContainer = document.getElementById('rule-tags-container');
    if (ruleTagsContainer) {
      ruleTagsContainer.innerHTML = '';
      const tags = [];
      if (fr.article69Applied) {
        tags.push({ text: '第69条短縮', cls: 'tag-primary' });
      }
      if (fr.article70Applied) {
        tags.push({ text: '第70条短縮', cls: 'tag-primary' });
      }
      if (fr.appliedSpecialFare && fr.appliedSpecialFare.name) {
        tags.push({
          text: `特定区間運賃（${fr.appliedSpecialFare.name}）`,
          detail: `特定区間運賃（${(fr.appliedSpecialFare.fare || 0).toLocaleString()}円）を適用`,
          cls: 'tag-success'
        });
      }
      if (fr.addonFare && fr.addonFare > 0) {
        const addonDetail = Array.isArray(fr.appliedAddonFares) && fr.appliedAddonFares.length > 0
          ? fr.appliedAddonFares.map(a => `${a.name} +${a.addOn}円`).join('・')
          : `+${fr.addonFare}円`;
        tags.push({
          text: `加算運賃（+${fr.addonFare}円）`,
          detail: `加算普通旅客運賃（${addonDetail}）を合算`,
          cls: 'tag-primary'
        });
      }
      if (fr.barrierFreeFee && fr.barrierFreeFee > 0) {
        tags.push({
          text: `バリアフリー料金（+${fr.barrierFreeFee}円）`,
          detail: `鉄道駅バリアフリー料金（${fr.barrierFreeFee}円）をあわせ収受`,
          cls: 'tag-primary'
        });
      }
      if (fr.hasBranchShortening) {
        const exList = Array.isArray(fr.branchExemptions) ? fr.branchExemptions : [];
        const hasBranchPass = exList.some(ex => ex.type === 'branch-pass');
        const hasSpecificTurn = exList.some(ex => ex.type === 'specific-train-turnaround');
        const prefix = (hasBranchPass && !hasSpecificTurn)
          ? '特定分岐区間'
          : (!hasBranchPass && hasSpecificTurn)
            ? '折り返し区間外乗車'
            : '特定分岐・折り返し特例';
        const labels = exList.map(ex => ex.label).filter(Boolean).join('・');
        const shortenStr = (typeof fr.branchShortenKm === 'number' && fr.branchShortenKm > 0)
          ? ` -${fr.branchShortenKm.toFixed(1)}km`
          : '';
        const tagText = labels ? `${prefix}（${labels}${shortenStr}）` : prefix;
        const nonStopoverText = labels
          ? `※折り返し区間内（${labels}間）は途中下車不可（下車時は別途運賃が必要）`
          : '※折り返し区間内は途中下車不可（下車時は別途運賃が必要）';
        tags.push({ text: tagText, detail: nonStopoverText, cls: 'tag-primary' });
      }

      // 新在別線・完全別線・選択乗車バッジ (旅規第16条の2, 第157条)
      if (result.parallelRuleBadges && result.parallelRuleBadges.length > 0) {
        result.parallelRuleBadges.forEach(b => {
          let cls = 'tag-primary';
          if (b.type === 'shin-zai-bessen') cls = 'tag-success';
          else if (b.type === 'full-separate' || b.type === 'art160-2-no-shinkansen-detour') cls = 'tag-accent';
          else if (b.type === 'optional-riding') cls = 'tag-primary';
          tags.push({ text: b.label, detail: b.detail, cls: cls });
        });
      }

      ruleTagsContainer.style.display = tags.length > 0 ? 'flex' : 'none';
      tags.forEach(t => {
        const span = document.createElement('span');
        span.className = `rule-tag ${t.cls}`;
        span.textContent = t.text;
        if (t.detail) span.title = t.detail;
        ruleTagsContainer.appendChild(span);
      });
    }

    // 概算距離・印字文字数上限警告
    const kiloWarnElem = document.getElementById('ticket-kilo-warning');
    if (kiloWarnElem) {
      const warnMsgs = [];
      if (result.hasEstimatedDistance && result.unregisteredLines && result.unregisteredLines.length > 0) {
        const lineNamesStr = result.unregisteredLines.join('、');
        warnMsgs.push(`※概算距離を含む（未登録路線: ${lineNamesStr}）`);
      }
      if (fr.marsPrintOverflow === true) {
        const overflowList = Array.isArray(fr.marsOverflowTokens) ? fr.marsOverflowTokens : [];
        if (overflowList.length > 0) {
          warnMsgs.push(`※印字あふれ（窓口手書き追記対象）：${overflowList.join('・')}`);
        } else {
          warnMsgs.push('※印字文字数上限超過（窓口手書き追記または印字省略対象）');
        }
      }
      if (warnMsgs.length > 0) {
        kiloWarnElem.textContent = warnMsgs.join(' / ');
        kiloWarnElem.style.display = 'inline-block';
      } else {
        kiloWarnElem.textContent = '';
        kiloWarnElem.style.display = 'none';
      }
    }
  }

  // コピートースト表示ヘルパー（common.js showToast へ統合）
  function showCopyToast(msg) {
    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      window.showToast(msg, 'success', 2000);
      return;
    }
    const copyToast = document.getElementById('copy-toast');
    if (copyToast) {
      copyToast.textContent = msg;
      copyToast.style.display = 'inline-block';
      copyToast.classList.add('show');
      setTimeout(() => {
        copyToast.classList.remove('show');
        setTimeout(() => {
          copyToast.style.display = 'none';
          copyToast.textContent = 'コピー完了';
        }, 300);
      }, 1800);
    }
  }

  // マルス普通乗車券面の高解像度 PNG 画像生成・保存 (純粋 Canvas 2D 描画)
  function exportMarsTicketPng(result) {
    if (!result) return;
    const fr = result.fareRules || {};
    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const deptSt = (typeof STATIONS !== 'undefined' && result.deptId && STATIONS[result.deptId])
      ? STATIONS[result.deptId]
      : (typeof STATIONS !== 'undefined' && result.deptName ? Object.values(STATIONS).find(s => s.name === result.deptName) : null);
    const companyKey = (typeof getTicketIssuingCompanyKey === 'function')
      ? getTicketIssuingCompanyKey(result, deptSt)
      : ((typeof getStationCompanyKey === 'function') ? getStationCompanyKey(deptSt) : 'east');

    const marsCountPng = fr.marsRouteCount || (Array.isArray(result.marsNamesList) && result.marsNamesList.length > 0 ? result.marsNamesList.length : (result.sections ? result.sections.length : 1));
    const isMarsIssuablePng = fr.isMarsIssuable !== false && marsCountPng <= 16;
    const is120mmPng = isMarsIssuablePng && (
      fr.marsTicketSize === '120mm' ||
      (!fr.marsTicketSize && (fr.marsConnectionCodeCount || 0) >= 11)
    );
    const ticketW = is120mmPng ? (430 * 120 / 57.5) : 640;

    // 2倍解像度 Canvas (85mm: 1280 × 860 / 120mm: 1795 × 860、基準高さ 430)
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(ticketW * 2);
    canvas.height = 860;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);

    // 1. 券面ベース背景
    ctx.fillStyle = 'rgb(236, 243, 237)';
    ctx.fillRect(0, 0, ticketW, 430);

    // 地紋タイルパターン (オフスクリーン Canvas 72 × 48)
    const patternCanvas = document.createElement('canvas');
    patternCanvas.width = 72;
    patternCanvas.height = 48;
    const pctx = patternCanvas.getContext('2d');
    pctx.scale(2, 2);
    const markChar = MARS_COMPANY_MARKS[companyKey] || 'E';

    pctx.strokeStyle = 'rgba(120, 165, 148, 0.35)';
    pctx.lineWidth = 0.6;
    pctx.beginPath();
    pctx.moveTo(0, 0); pctx.lineTo(36, 24);
    pctx.moveTo(0, 24); pctx.lineTo(36, 0);
    pctx.moveTo(0, 6); pctx.quadraticCurveTo(9, 0, 18, 6); pctx.quadraticCurveTo(27, 12, 36, 6);
    pctx.moveTo(0, 12); pctx.quadraticCurveTo(9, 6, 18, 12); pctx.quadraticCurveTo(27, 18, 36, 12);
    pctx.moveTo(0, 18); pctx.quadraticCurveTo(9, 12, 18, 18); pctx.quadraticCurveTo(27, 24, 36, 18);
    pctx.stroke();

    pctx.font = '900 5px "Noto Sans JP", sans-serif';
    pctx.fillStyle = 'rgba(120, 165, 148, 0.40)';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';
    pctx.fillText('JR', 9, 8.5);
    pctx.fillText(markChar, 27, 20.5);

    pctx.save();
    pctx.translate(18, 14);
    pctx.rotate(-20 * Math.PI / 180);
    pctx.font = '900 9px "Noto Sans JP", sans-serif';
    pctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    pctx.fillText('JR', 0, 0);
    pctx.restore();

    const pattern = ctx.createPattern(patternCanvas, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, ticketW, 430);
    }

    // 2. 濃い緑の帯 (y = 260〜320, h = 60)
    const bandGrad = ctx.createLinearGradient(0, 260, 0, 320);
    bandGrad.addColorStop(0, 'rgba(172, 210, 197, 0.2)');
    bandGrad.addColorStop(0.2, 'rgba(172, 210, 197, 0.65)');
    bandGrad.addColorStop(0.8, 'rgba(172, 210, 197, 0.65)');
    bandGrad.addColorStop(1, 'rgba(172, 210, 197, 0.2)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, 260, ticketW, 60);

    // 3. 券面タイトル・下線・幹在識別記号
    const titleCenterX = is120mmPng ? (ticketW / 2) : 240;
    const kanzaiMark = buildKanZaiMark(result);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 30px "Noto Sans JP", sans-serif';
    ctx.fillText('乗車券', titleCenterX, 55);

    if (kanzaiMark) {
      ctx.font = '700 18px "SFMono-Regular", Consolas, "Courier New", monospace';
      ctx.fillText(kanzaiMark, titleCenterX, 85);
    } else {
      // 幹在識別記号が無いときだけタイトル幅に合わせた黒下線を描画
      const titleWidth = ctx.measureText('乗車券').width;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#111827';
      ctx.beginPath();
      ctx.moveTo(titleCenterX - titleWidth / 2 - 2, 73);
      ctx.lineTo(titleCenterX + titleWidth / 2 + 2, 73);
      ctx.stroke();
    }

    // 4. 発着駅名行 (3カラム構造: 発駅スロット x=168, 中央ブロック矢印 x=320, 着駅スロット x=472)
    const displayDept = (fr.deptZoneApplied || (fr.displayDeptName && fr.displayDeptName === '大阪・新大阪')) ? fr.displayDeptName : getStationMarsName(result.deptId || result.deptName);
    const displayDest = (fr.destZoneApplied || (fr.displayDestName && fr.displayDestName === '大阪・新大阪')) ? fr.displayDestName : getStationMarsName(result.destId || result.destName);

    function drawRoundedRectPath(c, x, y, w, h, r) {
      c.beginPath();
      c.moveTo(x + r, y);
      c.lineTo(x + w - r, y);
      c.quadraticCurveTo(x + w, y, x + w, y + r);
      c.lineTo(x + w, y + h - r);
      c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      c.lineTo(x + r, y + h);
      c.quadraticCurveTo(x, y + h, x, y + h - r);
      c.lineTo(x, y + r);
      c.quadraticCurveTo(x, y, x + r, y);
      c.closePath();
    }

    const stationSlotWidth = is120mmPng ? (ticketW - 100 - 68) / 2 : 236;
    const deptSlotCenterX = 50 + stationSlotWidth / 2;
    const destSlotCenterX = ticketW - 50 - stationSlotWidth / 2;

    function drawStationSlot(stationName, isZone, slotCenterX) {
      const slotCenterY = 136;
      const slotWidth = stationSlotWidth;
      const hasBrackets = stationName.includes('(') || stationName.includes(')') || stationName.includes('（') || stationName.includes('）');
      const isSpread = !isZone && !hasBrackets && stationName.length >= 2 && stationName.length <= 4;

      if (isSpread) {
        // 目標幅: 2文字 160, 3文字 196, 4文字 216
        const targetW = stationName.length === 2 ? 160 : (stationName.length === 3 ? 196 : 216);
        const chars = Array.from(stationName);
        const n = chars.length;
        ctx.font = '900 48px "Noto Sans JP", sans-serif';
        ctx.fillStyle = '#111827';
        ctx.textBaseline = 'middle';

        const charWidths = chars.map(c => ctx.measureText(c).width);
        const sumCharW = charWidths.reduce((a, b) => a + b, 0);
        const gap = (n > 1) ? Math.max(0, (targetW - sumCharW) / (n - 1)) : 0;
        const actualW = Math.max(targetW, sumCharW);
        let curX = slotCenterX - actualW / 2;

        ctx.textAlign = 'left';
        for (let i = 0; i < n; i++) {
          ctx.fillText(chars[i], curX, slotCenterY);
          curX += charWidths[i] + gap;
        }
      } else {
        // 1文字、ゾーンマーク付き、または5文字以上（文字間0詰め＋長体圧縮）
        const zoneInfo = isZone ? (ZONE_SYMBOL_MAP[stationName] || null) : null;
        const badgeW = zoneInfo ? 32 : 0;
        const badgeGap = zoneInfo ? 2 : 0;

        ctx.font = '900 48px "Noto Sans JP", sans-serif';
        const textW = ctx.measureText(stationName).width;
        const naturalW = (zoneInfo ? badgeW + badgeGap : 0) + textW;

        let scaleX = 1.0;
        let scaleY = 1.0;
        if (naturalW > slotWidth) {
          const ratio = slotWidth / naturalW;
          if (ratio >= 0.52) {
            scaleX = ratio;
          } else {
            scaleX = 0.52;
            scaleY = ratio / 0.52;
          }
        }

        ctx.save();
        ctx.translate(slotCenterX, slotCenterY);
        ctx.scale(scaleX, scaleY);

        let curX = -naturalW / 2;

        if (zoneInfo) {
          const bX = curX;
          const bY = -16;
          drawRoundedRectPath(ctx, bX, bY, 32, 32, 3);
          if (zoneInfo.type === 'city') {
            ctx.fillStyle = '#111827';
            ctx.fill();
            ctx.font = '900 20px "Noto Sans JP", sans-serif';
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(zoneInfo.char, bX + 16, 0);
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = '#111827';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.font = '900 20px "Noto Sans JP", sans-serif';
            ctx.fillStyle = '#111827';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(zoneInfo.char, bX + 16, 0);
          }
          curX += badgeW + badgeGap;
        }

        ctx.font = '900 48px "Noto Sans JP", sans-serif';
        ctx.fillStyle = '#111827';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(stationName, curX, 0);
        ctx.restore();
      }
    }

    // 発駅スロット
    drawStationSlot(displayDept, fr.deptZoneApplied, deptSlotCenterX);

    // 中央マルス風ブロック矢印 (28 × 21)
    ctx.save();
    ctx.translate(ticketW / 2 - 14, 125.5);
    ctx.scale(28 / 32, 21 / 24);
    ctx.beginPath();
    ctx.moveTo(2, 8.5);
    ctx.lineTo(18, 8.5);
    ctx.lineTo(18, 3);
    ctx.lineTo(30, 12);
    ctx.lineTo(18, 21);
    ctx.lineTo(18, 15.5);
    ctx.lineTo(2, 15.5);
    ctx.closePath();
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.restore();

    // 着駅スロット
    drawStationSlot(displayDest, fr.destZoneApplied, destSlotCenterX);

    // 5. 小児インク抜きスタンプ (着駅スロット中央の直上, 論理サイズ 42 × 42)
    if (fareType === 'child') {
      const stampCanvas = document.createElement('canvas');
      stampCanvas.width = 84;
      stampCanvas.height = 84;
      const sctx = stampCanvas.getContext('2d');
      sctx.scale(2, 2);
      drawRoundedRectPath(sctx, 0, 0, 42, 42, 4);
      sctx.fillStyle = '#111827';
      sctx.fill();
      sctx.globalCompositeOperation = 'destination-out';
      sctx.font = '900 26px "Noto Sans JP", sans-serif';
      sctx.textAlign = 'center';
      sctx.textBaseline = 'middle';
      sctx.fillText('小', 21, 21);
      ctx.drawImage(stampCanvas, destSlotCenterX - 21, 64, 42, 42);
    }

    // 6. 1行目：経由 (x = 50〜ticketW-24, top = 167, h = 22, font-size = 18)
    const marsStr = fr.marsPrintedString || result.marsString || '(直通)';
    const viaCenterY = 178;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111827';
    ctx.font = '800 18px "Noto Sans JP", sans-serif';
    const viaPrefix = '経由：';
    const prefixW = ctx.measureText(viaPrefix).width;
    ctx.fillText(viaPrefix, 50, viaCenterY);

    ctx.font = '700 18px "Noto Sans JP", sans-serif';
    const contentStartX = 50 + prefixW + 2;
    const availViaW = (ticketW - 24) - contentStartX;
    const viaTextW = ctx.measureText(marsStr).width;
    if (viaTextW <= availViaW) {
      ctx.fillText(marsStr, contentStartX, viaCenterY);
    } else {
      const viaRatio = availViaW / viaTextW;
      if (viaRatio >= 0.55) {
        ctx.save();
        ctx.translate(contentStartX, viaCenterY);
        ctx.scale(viaRatio, 1);
        ctx.fillText(marsStr, 0, 0);
        ctx.restore();
      } else {
        let truncatedVia = marsStr;
        while (truncatedVia.length > 1 && ctx.measureText(truncatedVia + '…').width * 0.55 > availViaW) {
          truncatedVia = truncatedVia.slice(0, -1);
        }
        ctx.save();
        ctx.translate(contentStartX, viaCenterY);
        ctx.scale(0.55, 1);
        ctx.fillText(truncatedVia + '…', 0, 0);
        ctx.restore();
      }
    }

    // 7. 2行目左：有効期間 (x = 70, top = 193, h = 30, 数字 30px / 文字 18px インク底辺揃え)
    const dateStr = ROUTE_STATE.ticketDate || getLocalISODate();
    const [y, m, d] = dateStr.split('-').map(Number);
    const validDays = fr.validityDays || 1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    const bottomY = 223;
    const drawBottomAligned = (text, x, descentSample) => {
      const metrics = ctx.measureText(descentSample || text);
      const descent = (typeof metrics.actualBoundingBoxDescent === 'number') ? metrics.actualBoundingBoxDescent : 0;
      ctx.fillText(text, x, bottomY - descent);
    };

    if (fr.isSuburbanOnly || validDays === 1) {
      let curXPos = 70;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${m}`, curXPos);
      curXPos += ctx.measureText(`${m}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('月', curXPos);
      curXPos += ctx.measureText('月').width + 1;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${d}`, curXPos);
      curXPos += ctx.measureText(`${d}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('日当日限り有効', curXPos);
    } else {
      const sDate = new Date(y, m - 1, d);
      const eDate = new Date(sDate);
      eDate.setDate(sDate.getDate() + validDays - 1);
      const em = eDate.getMonth() + 1;
      const ed = eDate.getDate();

      let curXPos = 70;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${m}`, curXPos);
      curXPos += ctx.measureText(`${m}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('月', curXPos);
      curXPos += ctx.measureText('月').width + 1;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${d}`, curXPos);
      curXPos += ctx.measureText(`${d}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('日から', curXPos);
      curXPos += ctx.measureText('日から').width + 1;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${em}`, curXPos);
      curXPos += ctx.measureText(`${em}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('月', curXPos);
      curXPos += ctx.measureText('月').width + 1;
      ctx.font = '900 30px "Noto Sans JP", sans-serif';
      drawBottomAligned(`${ed}`, curXPos);
      curXPos += ctx.measureText(`${ed}`).width + 1;
      ctx.font = '800 18px "Noto Sans JP", sans-serif';
      drawBottomAligned('日まで有効', curXPos);
    }

    // 8. 2行目右：発売額 (右端 604, top = 193, h = 30, 数字 30px / ￥ 18px インク底辺揃え)
    const adultFare = fr.adultFare || fr.baseFare || 0;
    const childFare = fr.childFare !== undefined ? fr.childFare : Math.floor(adultFare / 2 / 10) * 10;
    const isStudentEligible = fr.isStudentEligible !== undefined ? fr.isStudentEligible : ((fr.fareBasisKm || result.totalKm) > 100.0);
    const studentFare = isStudentEligible ? (fr.studentFare !== undefined ? fr.studentFare : Math.floor(adultFare * 0.8 / 10) * 10) : adultFare;
    let displayFare = adultFare;
    if (fareType === 'child') displayFare = childFare;
    else if (fareType === 'student') displayFare = studentFare;

    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#111827';
    ctx.font = '900 30px "Noto Sans JP", sans-serif';
    const fareRightX = ticketW - 36;
    const fareStr = displayFare.toLocaleString();
    drawBottomAligned(fareStr, fareRightX, fareStr.replace(/,/g, '') || fareStr);
    const fareWidth = ctx.measureText(fareStr).width;
    ctx.font = '900 18px "Noto Sans JP", sans-serif';
    drawBottomAligned('￥', fareRightX - fareWidth - 2);

    // 9. 3行目：途中下車文言 (x = 70, top = 230, 18px, 右余白 36 まで)
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '800 18px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#111827';
    let stopoverText = '';
    if (!fr.stopoverAllowed) {
      stopoverText = '下車前途無効';
    } else if (fr.deptZoneApplied || fr.destZoneApplied) {
      stopoverText = '券面表示の都区市内各駅下車前途無効';
    }
    if (stopoverText) {
      const textW = ctx.measureText(stopoverText).width;
      const maxStopoverW = (ticketW - 36) - 70;
      const stopoverCenterY = 240;
      if (textW > maxStopoverW) {
        const scaleX = Math.max(0.5, maxStopoverW / textW);
        ctx.save();
        ctx.translate(70, stopoverCenterY);
        ctx.scale(scaleX, 1);
        ctx.fillText(stopoverText, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(stopoverText, 70, stopoverCenterY);
      }
    }

    // 10. 学割携帯証明ブロック (right = 28 基準・top = 258 付近、左揃え)
    if (fareType === 'student' && isStudentEligible) {
      const line1Part1 = '証明書 ';
      const line1Part2 = '学割';
      const line2Text = 'を携帯してください。';

      ctx.font = '700 18px "Noto Sans JP", sans-serif';
      const w1 = ctx.measureText(line1Part1).width;
      const line2W = ctx.measureText(line2Text).width;

      ctx.font = '900 16px "Noto Sans JP", sans-serif';
      const boxTextW = ctx.measureText(line1Part2).width;
      const boxW = boxTextW + 8;
      const boxH = 20;

      const totalCertW = Math.max(w1 + boxW, line2W);
      const certLeft = (ticketW - 28) - totalCertW;
      const certTop = 258;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '700 18px "Noto Sans JP", sans-serif';
      ctx.fillStyle = '#111827';
      ctx.fillText(line1Part1, certLeft, certTop + 11);

      const boxX = certLeft + w1;
      const boxY = certTop;
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.textAlign = 'center';
      ctx.font = '900 16px "Noto Sans JP", sans-serif';
      ctx.fillText(line1Part2, boxX + boxW / 2, boxY + boxH / 2);

      ctx.textAlign = 'left';
      ctx.font = '700 18px "Noto Sans JP", sans-serif';
      ctx.fillText(line2Text, certLeft, certTop + 34);
    }

    // 11. 発売日
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '800 17px "Noto Sans JP", sans-serif';
    ctx.fillStyle = '#111827';
    const mStr = m < 10 ? `-${m}` : `${m}`;
    const dStr = d < 10 ? `-${d}` : `${d}`;
    ctx.fillText(`${y}.${mStr}.${dStr}`, 50, 342);

    // 画像保存（スマホ：写真アルバム/共有シート、PC：PNGダウンロード）+ 経路リンクをEXIF/PNGメタデータへ埋め込み
    const cleanDept = displayDept.replace(/［.*?］|\[.*?\]/g, '');
    const cleanDest = displayDest.replace(/［.*?］|\[.*?\]/g, '');
    const fileName = `jr-ticket_${cleanDept}_${cleanDest}.png`;
    const shareUrl = window.location.href;
    const dataUrl = canvas.toDataURL('image/png');
    const pngBytes = injectPngUrlMetadata(dataUrlToUint8Array(dataUrl), shareUrl);
    const blob = new Blob([pngBytes], { type: 'image/png' });
    const file = (typeof File === 'function')
      ? new File([blob], fileName, { type: 'image/png' })
      : null;

    const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')
      || (navigator.maxTouchPoints > 1 && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

    if (isMobileDevice) {
      if (file && navigator.share && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
        navigator.share({ files: [file] }).then(() => {
          showCopyToast('写真に保存できる共有メニューを表示しました');
        }).catch((err) => {
          if (err && err.name === 'AbortError') return;
          const fallbackUrl = URL.createObjectURL(blob);
          openTicketImageSaveModal(fallbackUrl, shareUrl);
        });
      } else {
        const modalUrl = URL.createObjectURL(blob);
        openTicketImageSaveModal(modalUrl, shareUrl);
      }
      return;
    }

    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showCopyToast('画像を保存しました');
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
  }

  function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  let pngCrcTable = null;
  function crc32Bytes(bytes) {
    if (!pngCrcTable) {
      pngCrcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
          c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        pngCrcTable[n] = c >>> 0;
      }
    }
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = pngCrcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function makePngChunk(typeStr, dataBytes) {
    const len = dataBytes.length;
    const chunk = new Uint8Array(12 + len);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, len, false);
    for (let i = 0; i < 4; i++) {
      chunk[4 + i] = typeStr.charCodeAt(i);
    }
    chunk.set(dataBytes, 8);
    const crc = crc32Bytes(chunk.subarray(4, 8 + len));
    dv.setUint32(8 + len, crc, false);
    return chunk;
  }

  function injectPngUrlMetadata(pngBytes, urlText) {
    try {
      if (!pngBytes || pngBytes.length < 33 || !urlText) return pngBytes;
      // PNG シグネチャ確認 (89 50 4E 47 0D 0A 1A 0A)
      const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
      for (let i = 0; i < 8; i++) {
        if (pngBytes[i] !== sig[i]) return pngBytes;
      }
      // IHDR チャンク末尾を特定
      const dv = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
      const ihdrLen = dv.getUint32(8, false);
      const insertPos = 8 + 12 + ihdrLen;
      if (insertPos >= pngBytes.length) return pngBytes;

      const encoder = new TextEncoder();
      const urlUtf8 = encoder.encode(urlText);

      // 1. PNG eXIf チャンク (TIFF LE: Tag 0x010E ImageDescription -> iOS 写真アプリ等のキャプションに対応)
      const asciiLen = urlUtf8.length + 1;
      const tiffHeaderSize = 8;
      const ifdSize = 2 + 12 + 4; // count(2) + 1 entry(12) + nextIfd(4)
      const valueOffset = tiffHeaderSize + ifdSize; // 26
      const exifPayload = new Uint8Array(valueOffset + (asciiLen <= 4 ? 0 : asciiLen));
      const edv = new DataView(exifPayload.buffer);
      exifPayload[0] = 0x49; // 'I'
      exifPayload[1] = 0x49; // 'I'
      edv.setUint16(2, 42, true);
      edv.setUint32(4, 8, true); // IFD0 offset
      edv.setUint16(8, 1, true); // 1 entry
      edv.setUint16(10, 0x010e, true); // Tag: ImageDescription
      edv.setUint16(12, 2, true); // Type: ASCII
      edv.setUint32(14, asciiLen, true);
      if (asciiLen <= 4) {
        exifPayload.set(urlUtf8, 18);
      } else {
        edv.setUint32(18, valueOffset, true);
        exifPayload.set(urlUtf8, valueOffset);
      }
      edv.setUint32(22, 0, true); // Next IFD = 0
      const exifChunk = makePngChunk('eXIf', exifPayload);

      // 2. PNG iTXt チャンク ("Description")
      const kwBytes = encoder.encode('Description');
      const itxtPayload = new Uint8Array(kwBytes.length + 1 + 2 + 1 + 1 + urlUtf8.length);
      let p = 0;
      itxtPayload.set(kwBytes, p); p += kwBytes.length;
      itxtPayload[p++] = 0; // null separator
      itxtPayload[p++] = 0; // compression flag
      itxtPayload[p++] = 0; // compression method
      itxtPayload[p++] = 0; // language tag (empty + null)
      itxtPayload[p++] = 0; // translated keyword (empty + null)
      itxtPayload.set(urlUtf8, p);
      const itxtChunk = makePngChunk('iTXt', itxtPayload);

      const out = new Uint8Array(pngBytes.length + exifChunk.length + itxtChunk.length);
      out.set(pngBytes.subarray(0, insertPos), 0);
      out.set(exifChunk, insertPos);
      out.set(itxtChunk, insertPos + exifChunk.length);
      out.set(pngBytes.subarray(insertPos), insertPos + exifChunk.length + itxtChunk.length);
      return out;
    } catch (e) {
      return pngBytes;
    }
  }

  function openTicketImageSaveModal(imgUrl, shareUrl) {
    let modal = document.getElementById('ticket-image-save-modal');
    if (modal) {
      const oldImg = modal.querySelector('img');
      if (oldImg && oldImg.dataset.blobUrl && oldImg.dataset.blobUrl.startsWith('blob:')) {
        URL.revokeObjectURL(oldImg.dataset.blobUrl);
      }
      modal.remove();
    }

    modal = document.createElement('div');
    modal.id = 'ticket-image-save-modal';
    modal.className = 'ticket-save-modal';
    modal.innerHTML = `
      <div class="ticket-save-modal-backdrop"></div>
      <div class="ticket-save-modal-card" role="dialog" aria-modal="true" aria-label="きっぷ画像保存">
        <div class="ticket-save-modal-header">
          <span class="ticket-save-modal-title">アルバム保存</span>
          <button type="button" class="ticket-save-modal-close" aria-label="閉じる">✕</button>
        </div>
        <p class="ticket-save-modal-hint">画像を長押しして「写真に保存」を選択してください</p>
        <div class="ticket-save-modal-img-wrap">
          <img class="ticket-save-modal-img" alt="JR普通乗車券">
        </div>
        <div class="ticket-save-modal-actions">
          <button type="button" class="btn-secondary btn-sm ticket-save-copy-link">URLコピー</button>
          <button type="button" class="btn-secondary btn-sm ticket-save-done-btn">閉じる</button>
        </div>
      </div>
    `;

    const imgEl = modal.querySelector('.ticket-save-modal-img');
    imgEl.src = imgUrl;
    imgEl.dataset.blobUrl = imgUrl;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    };
    const closeModal = () => {
      document.removeEventListener('keydown', onKeyDown);
      deactivateModalFocus(modal);
      if (imgUrl && imgUrl.startsWith('blob:')) {
        setTimeout(() => URL.revokeObjectURL(imgUrl), 500);
      }
      modal.remove();
    };
    document.addEventListener('keydown', onKeyDown);

    modal.querySelector('.ticket-save-modal-backdrop').addEventListener('click', closeModal);
    modal.querySelector('.ticket-save-modal-close').addEventListener('click', closeModal);
    modal.querySelector('.ticket-save-done-btn').addEventListener('click', closeModal);
    const copyLinkBtn = modal.querySelector('.ticket-save-copy-link');
    copyLinkBtn.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
          showCopyToast('URLをコピーしました');
        }).catch(() => {
          copyFallback(shareUrl, copyLinkBtn);
          showCopyToast('URLをコピーしました');
        });
      } else {
        copyFallback(shareUrl, copyLinkBtn);
        showCopyToast('URLをコピーしました');
      }
    });

    document.body.appendChild(modal);
    activateModalFocus(modal, modal.querySelector('.ticket-save-done-btn'));
  }

  // 探索履歴管理 (localStorage: jr_map_route_history_v1)
  const HISTORY_STORAGE_KEY = 'jr_map_route_history_v1';
  function loadRouteHistory() {
    try {
      const json = localStorage.getItem(HISTORY_STORAGE_KEY);
      return json ? JSON.parse(json) : [];
    } catch (e) {
      return [];
    }
  }

  function saveRouteHistory(result) {
    if (!result || !result.success) return;
    try {
      const history = loadRouteHistory();
      const isCheapest = (ROUTE_STATE.searchMode === 'cheapest');
      let item;

      if (isCheapest) {
        const bestPlan = result.plans && result.plans[0];
        const deptMars = getStationHistoryName(result.deptId || result.deptName);
        const destMars = result.destId ? getStationHistoryName(result.destId || result.destName) : (ROUTE_STATE.cheapestReturn ? deptMars : '');
        const viaMarsList = (result.viaIds || []).map(id => getStationHistoryName(id));
        const fare = bestPlan ? (bestPlan.totalFare || 0) : 0;
        const km = bestPlan ? (bestPlan.totalKm || 0) : 0;

        item = {
          deptId: result.deptId,
          destId: ROUTE_STATE.cheapestReturn ? null : result.destId,
          viaIds: result.viaIds || [],
          deptName: deptMars,
          destName: destMars,
          viaNames: viaMarsList,
          mode: 'cheapest',
          returnToStart: !!ROUTE_STATE.cheapestReturn,
          autoOrder: !!ROUTE_STATE.cheapestAutoOrder,
          preferStopover: !!ROUTE_STATE.cheapestPreferStopover,
          useShinkansen: false,
          shsegs: [],
          fareType: ROUTE_STATE.currentFareType || 'adult',
          fare: fare,
          km: km,
          timestamp: Date.now()
        };
      } else {
        const deptMars = getStationHistoryName(result.deptId || result.deptName);
        const destMars = getStationHistoryName(result.destId || result.destName);
        const viaMarsList = (result.viaIds || []).map(id => getStationHistoryName(id));
        const fr = result.fareRules || {};
        const fare = fr.adultFare || fr.baseFare || 0;

        const historyMode = ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest';

        item = {
          deptId: result.deptId,
          destId: result.destId,
          viaIds: result.viaIds || [],
          deptName: deptMars,
          destName: destMars,
          viaNames: viaMarsList,
          mode: historyMode,
          requireOneWay: !!ROUTE_STATE.requireOneWay,
          useShinkansen: ROUTE_STATE.useShinkansen,
          shsegs: (ROUTE_STATE.shinkansenSegments || []).map(s => ({ fromId: s.fromId, toId: s.toId })),
          stopoverRanges: (ROUTE_STATE.stopoverRanges || []).map(r => ({ fromId: r.fromId, toId: r.toId })),
          allowOverlap: !!ROUTE_STATE.allowOverlapAcrossSplits,
          fareType: ROUTE_STATE.currentFareType || 'adult',
          fare: fare,
          km: result.totalKm,
          timestamp: Date.now()
        };
      }

      const existingIdx = history.findIndex(h => {
        if (h.mode !== item.mode) return false;
        if (h.mode === 'cheapest') {
          return h.deptId === item.deptId &&
            h.destId === item.destId &&
            JSON.stringify(h.viaIds || []) === JSON.stringify(item.viaIds || []) &&
            !!h.returnToStart === !!item.returnToStart &&
            !!h.autoOrder === !!item.autoOrder &&
            !!h.preferStopover === !!item.preferStopover &&
            h.useShinkansen === item.useShinkansen;
        }
        return h.deptId === item.deptId &&
          h.destId === item.destId &&
          JSON.stringify(h.viaIds) === JSON.stringify(item.viaIds) &&
          h.useShinkansen === item.useShinkansen &&
          JSON.stringify(h.shsegs || []) === JSON.stringify(item.shsegs || []) &&
          JSON.stringify(h.stopoverRanges || []) === JSON.stringify(item.stopoverRanges || []) &&
          !!h.allowOverlap === !!item.allowOverlap;
      });
      if (existingIdx >= 0) {
        history.splice(existingIdx, 1);
      }
      history.unshift(item);
      if (history.length > 10) history.length = 10;
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
      renderRouteHistory();
    } catch (e) {
      console.warn('Failed to save route history:', e);
    }
  }

  function renderRouteHistory() {
    const details = document.getElementById('route-history-details');
    const summary = document.getElementById('route-history-summary');
    const list = document.getElementById('route-history-list');
    if (!details || !summary || !list) return;

    const history = loadRouteHistory();
    if (!history || history.length === 0) {
      details.style.display = 'none';
      return;
    }

    details.style.display = 'block';
    summary.textContent = `最近の履歴 (${history.length}件)`;
    list.innerHTML = '';

    history.forEach((h, idx) => {
      const itemEl = document.createElement('div');
      itemEl.className = 'route-history-item';

      const mainEl = document.createElement('div');
      mainEl.className = 'route-history-main';

      const titleEl = document.createElement('div');
      titleEl.className = 'route-history-title';
      let titleText = '';
      if (h.mode === 'cheapest') {
        const viaList = (h.viaNames && h.viaNames.length > 0) ? `(${h.viaNames.join('・')})` : '';
        if (h.returnToStart) {
          titleText = viaList ? `${h.deptName} 発 周遊 ${viaList}` : `${h.deptName} 発 周遊`;
        } else {
          titleText = viaList ? `${h.deptName} → ${viaList} → ${h.destName || '（経由のみ）'}` : `${h.deptName} → ${h.destName}`;
        }
      } else {
        titleText = `${h.deptName} → ${h.destName}`;
        if (h.viaNames && h.viaNames.length > 0) {
          titleText = `${h.deptName} → (${h.viaNames.join('・')}) → ${h.destName}`;
        }
      }
      titleEl.textContent = titleText;

      const subEl = document.createElement('div');
      subEl.className = 'route-history-sub';
      const kmStr = (h.km !== undefined && h.km > 0) ? `${h.km.toFixed(1)}km` : '';
      const fareStr = h.fare ? `￥${h.fare.toLocaleString()}` : '';

      if (h.mode === 'cheapest') {
        const tripStr = h.returnToStart ? '周遊' : '片道';
        const orderStr = h.autoOrder ? '順序自動' : '順序固定';
        const stopoverStr = h.preferStopover ? '途中下車優先' : '';
        const shStr = h.useShinkansen ? '新幹線ON' : '';
        subEl.textContent = ['周遊・お得', tripStr, orderStr, stopoverStr, shStr, kmStr, fareStr].filter(Boolean).join(' · ');
      } else {
        const modeStr = h.mode === 'oneway' ? '重複なし' : '最短';
        const shStr = h.useShinkansen ? '新幹線ON' : '在来線';
        subEl.textContent = [modeStr, shStr, kmStr, fareStr].filter(Boolean).join(' · ');
      }

      mainEl.appendChild(titleEl);
      mainEl.appendChild(subEl);
      makeKeyboardActivatable(mainEl, () => {
        applyHistoryItem(h);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-history-del';
      delBtn.textContent = '✕';
      delBtn.title = 'この履歴を削除';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteHistoryItem(idx);
      });

      itemEl.appendChild(mainEl);
      itemEl.appendChild(delBtn);
      list.appendChild(itemEl);
    });
  }

  function applyHistoryItem(h) {
    if (!h || typeof STATIONS === 'undefined') return;
    const fromSt = STATIONS[h.deptId];
    if (!fromSt) return;

    const deptInput = document.getElementById('route-dept-input');
    if (deptInput) setStationInputValue(deptInput, fromSt);

    const rawMode = h.mode || 'route';
    const isCheapest = (rawMode === 'cheapest');

    if (isCheapest) {
      ROUTE_STATE.searchMode = 'cheapest';
      ROUTE_STATE.cheapestReturn = (h.returnToStart !== undefined) ? !!h.returnToStart : true;
      ROUTE_STATE.cheapestAutoOrder = (h.autoOrder !== undefined) ? !!h.autoOrder : true;
      ROUTE_STATE.cheapestPreferStopover = (h.preferStopover !== undefined) ? !!h.preferStopover : true;

      const chkReturn = document.getElementById('chk-cheapest-return');
      if (chkReturn) chkReturn.checked = ROUTE_STATE.cheapestReturn;
      const chkAutoOrder = document.getElementById('chk-cheapest-auto-order');
      if (chkAutoOrder) chkAutoOrder.checked = ROUTE_STATE.cheapestAutoOrder;
      const chkPrefer = document.getElementById('chk-cheapest-prefer-stopover');
      if (chkPrefer) chkPrefer.checked = ROUTE_STATE.cheapestPreferStopover;

      updateRouteModeUI('cheapest', { skipReturnAutoDetect: true });

      // 行きたい駅の設定
      const viaContainer = document.getElementById('route-via-container');
      if (viaContainer) viaContainer.innerHTML = '';
      if (h.viaIds && h.viaIds.length > 0) {
        h.viaIds.forEach(vId => {
          const vSt = STATIONS[vId];
          if (vSt) addViaStationRow(vSt);
        });
      } else if (ROUTE_STATE.cheapestReturn) {
        addViaStationRow();
      }

      // 着駅（片道時のみ）
      const destInput = document.getElementById('route-dest-input');
      if (destInput) {
        if (!ROUTE_STATE.cheapestReturn && h.destId && STATIONS[h.destId]) {
          setStationInputValue(destInput, STATIONS[h.destId]);
        } else {
          clearStationInputValue(destInput);
        }
      }
    } else {
      const toSt = STATIONS[h.destId];
      if (!toSt) return;

      if (rawMode === 'oneway' || h.requireOneWay) {
        ROUTE_STATE.requireOneWay = true;
        updateRouteModeUI('oneway');
      } else {
        ROUTE_STATE.requireOneWay = false;
        updateRouteModeUI('shortest');
      }

      const viaContainer = document.getElementById('route-via-container');
      if (viaContainer) viaContainer.innerHTML = '';
      if (h.viaIds && h.viaIds.length > 0) {
        h.viaIds.forEach(vId => {
          const vSt = STATIONS[vId];
          if (vSt) addViaStationRow(vSt);
        });
      }

      const destInput = document.getElementById('route-dest-input');
      if (destInput) setStationInputValue(destInput, toSt);
    }

    const activeUiMode = isCheapest ? 'cheapest' : 'route';
    document.querySelectorAll('.route-mode-btn').forEach(b => {
      if (b.getAttribute('data-mode') === activeUiMode) b.classList.add('active');
      else b.classList.remove('active');
    });

    ROUTE_STATE.useShinkansen = !!h.useShinkansen;
    const shChk = document.getElementById('chk-use-shinkansen');
    if (shChk) shChk.checked = ROUTE_STATE.useShinkansen;

    ROUTE_STATE.shinkansenSegments = [];
    if (h.shsegs && Array.isArray(h.shsegs)) {
      h.shsegs.forEach(s => {
        if (s.fromId && s.toId && STATIONS[s.fromId] && STATIONS[s.toId]) {
          addShinkansenSegment(STATIONS[s.fromId], STATIONS[s.toId]);
        }
      });
      renderShinkansenSegmentsList();
    }

    ROUTE_STATE.pendingStopoverRanges = (!isCheapest && Array.isArray(h.stopoverRanges) && h.stopoverRanges.length > 0)
      ? h.stopoverRanges.map(r => ({ fromId: r.fromId, toId: r.toId }))
      : null;
    ROUTE_STATE.pendingAllowOverlapAcrossSplits = (!isCheapest && h.allowOverlap) ? true : false;
    ROUTE_STATE.pendingAutoApplyOverlapSplit = (!isCheapest && !!h.allowOverlap);

    ROUTE_STATE.currentFareType = h.fareType || 'adult';
    const fareBtns = document.querySelectorAll('.fare-type-btn');
    fareBtns.forEach(b => {
      if (b.getAttribute('data-type') === ROUTE_STATE.currentFareType) b.classList.add('active');
      else b.classList.remove('active');
    });

    updateViaStationNumbers();
    syncAllInputClearButtons();
    executeRouteSearch();
  }

  function deleteHistoryItem(idx) {
    const history = loadRouteHistory();
    if (idx >= 0 && idx < history.length) {
      history.splice(idx, 1);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
      } catch (e) {
        console.warn('Failed to delete route history item:', e);
        showToast('履歴の削除に失敗しました', 2400);
        return;
      }
      renderRouteHistory();
    }
  }

  function clearAllHistory() {
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to clear route history:', e);
      showToast('履歴の消去に失敗しました', 2400);
      return;
    }
    renderRouteHistory();
  }

  // お気に入り（ピン留め）管理 (localStorage: jr_map_route_favorites_v1)
  const FAVORITES_STORAGE_KEY = 'jr_map_route_favorites_v1';
  const MAX_FAVORITES_COUNT = 30;

  function loadRouteFavorites() {
    try {
      const json = localStorage.getItem(FAVORITES_STORAGE_KEY);
      const parsed = json ? JSON.parse(json) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
      return [];
    }
  }

  function saveRouteFavoritesList(list) {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(list));
      return true;
    } catch (e) {
      console.warn('Failed to save route favorites:', e);
      showToast('保存容量不足などのためお気に入りを保存できませんでした', 2800);
      return false;
    }
  }

  function buildCurrentFavoriteSeed() {
    if (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestPlanResult) {
      const optRes = ROUTE_STATE.cheapestPlanResult;
      const curPlan = optRes.plans && optRes.plans[ROUTE_STATE.activePlanIdx || 0];
      const deptMars = getStationHistoryName(optRes.deptId);
      const destMars = optRes.destId ? getStationHistoryName(optRes.destId) : (optRes.returnToStart ? deptMars : '');
      const viaIds = Array.isArray(optRes.visitIds) ? optRes.visitIds.slice() : [];
      const viaNames = viaIds.map(id => getStationHistoryName(id));
      const viaText = viaNames.length > 0 ? `(${viaNames.join('・')})` : '';
      const defaultName = optRes.returnToStart
        ? (viaText ? `${deptMars}発 周遊 ${viaText}` : `${deptMars}発 周遊`)
        : (viaText ? `${deptMars}→${viaText}→${destMars || ''}` : `${deptMars}→${destMars}`);

      return {
        defaultName,
        deptId: optRes.deptId,
        destId: optRes.returnToStart ? null : optRes.destId,
        viaIds,
        deptName: deptMars,
        destName: destMars,
        viaNames,
        mode: 'cheapest',
        returnToStart: !!optRes.returnToStart,
        autoOrder: !!(ROUTE_STATE.cheapestAutoOrder),
        preferStopover: !!(optRes.preferStopover !== undefined ? optRes.preferStopover : ROUTE_STATE.cheapestPreferStopover),
        useShinkansen: false,
        shsegs: [],
        fareType: ROUTE_STATE.currentFareType || 'adult',
        fare: curPlan ? (curPlan.totalFare || 0) : (optRes.cheapestFare || 0),
        km: curPlan ? (curPlan.totalKm || 0) : 0
      };
    }

    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!baseRes || !baseRes.success) return null;

    const deptMars = getStationHistoryName(baseRes.deptId || baseRes.deptName);
    const destMars = getStationHistoryName(baseRes.destId || baseRes.destName);
    const viaIds = Array.isArray(baseRes.viaIds) ? baseRes.viaIds.slice() : [];
    const viaNames = viaIds.map(id => getStationHistoryName(id));
    const viaText = viaNames.length > 0 ? `(${viaNames.join('・')})` : '';
    const defaultName = viaText ? `${deptMars}→${viaText}→${destMars}` : `${deptMars}→${destMars}`;

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const fr = baseRes.fareRules || {};
    let fare = fr.adultFare || fr.baseFare || 0;
    if (window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.getTicketPrice && fr.isAvailable !== false) {
      const f = window.JR_OPTIMIZER_ENGINE.getTicketPrice(fr, fareType);
      if (Number.isFinite(f)) fare = f;
    }
    if (ROUTE_STATE.appliedSplitPlan && typeof ROUTE_STATE.appliedSplitPlan.totalFare === 'number') {
      fare = ROUTE_STATE.appliedSplitPlan.totalFare;
    }

    return {
      defaultName,
      deptId: baseRes.deptId,
      destId: baseRes.destId,
      viaIds,
      deptName: deptMars,
      destName: destMars,
      viaNames,
      mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
      requireOneWay: !!ROUTE_STATE.requireOneWay,
      useShinkansen: !!ROUTE_STATE.useShinkansen,
      shsegs: (ROUTE_STATE.shinkansenSegments || []).map(s => ({ fromId: s.fromId, toId: s.toId })),
      stopoverRanges: (ROUTE_STATE.stopoverRanges || []).map(r => ({ fromId: r.fromId, toId: r.toId })),
      allowOverlap: !!ROUTE_STATE.allowOverlapAcrossSplits,
      fareType,
      fare,
      km: baseRes.totalKm || 0
    };
  }

  function isSameSavedRouteItem(a, b) {
    if (!a || !b || a.mode !== b.mode) return false;
    if (a.mode === 'cheapest') {
      return a.deptId === b.deptId &&
        a.destId === b.destId &&
        JSON.stringify(a.viaIds || []) === JSON.stringify(b.viaIds || []) &&
        !!a.returnToStart === !!b.returnToStart &&
        !!a.autoOrder === !!b.autoOrder &&
        !!a.preferStopover === !!b.preferStopover;
    }
    return a.deptId === b.deptId &&
      a.destId === b.destId &&
      JSON.stringify(a.viaIds || []) === JSON.stringify(b.viaIds || []) &&
      !!a.useShinkansen === !!b.useShinkansen &&
      JSON.stringify(a.shsegs || []) === JSON.stringify(b.shsegs || []) &&
      JSON.stringify(a.stopoverRanges || []) === JSON.stringify(b.stopoverRanges || []) &&
      !!a.allowOverlap === !!b.allowOverlap;
  }

  function updateFavoriteSaveButtonsUI() {
    const seed = buildCurrentFavoriteSeed();
    const favs = loadRouteFavorites();
    const matched = seed ? favs.some(f => isSameSavedRouteItem(f, seed)) : false;

    const btns = [
      document.getElementById('btn-save-favorite-route'),
      document.getElementById('btn-save-favorite-cheapest')
    ];
    btns.forEach(btn => {
      if (!btn) return;
      btn.classList.toggle('is-saved', matched);
      btn.textContent = matched ? '★ 保存済' : '☆ お気に入り保存';
    });
  }

  function saveRouteFavorite(customName) {
    const seed = buildCurrentFavoriteSeed();
    if (!seed) return null;

    const favs = loadRouteFavorites();
    const cleanName = String(customName || '').trim() || seed.defaultName;
    const item = {
      id: `fav_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      createdAt: Date.now(),
      deptId: seed.deptId,
      destId: seed.destId,
      viaIds: seed.viaIds,
      deptName: seed.deptName,
      destName: seed.destName,
      viaNames: seed.viaNames,
      mode: seed.mode,
      requireOneWay: seed.requireOneWay,
      returnToStart: seed.returnToStart,
      autoOrder: seed.autoOrder,
      preferStopover: seed.preferStopover,
      useShinkansen: seed.useShinkansen,
      shsegs: seed.shsegs,
      stopoverRanges: seed.stopoverRanges || [],
      allowOverlap: !!seed.allowOverlap,
      fareType: seed.fareType,
      fare: seed.fare,
      km: seed.km
    };

    favs.unshift(item);
    if (favs.length > MAX_FAVORITES_COUNT) favs.length = MAX_FAVORITES_COUNT;
    const ok = saveRouteFavoritesList(favs);
    if (!ok) return null;
    renderRouteFavorites();
    updateFavoriteSaveButtonsUI();
    return item;
  }

  function renameRouteFavorite(favId, newName) {
    const trimmed = String(newName || '').trim();
    if (!trimmed) return false;
    const favs = loadRouteFavorites();
    const target = favs.find(f => f.id === favId);
    if (!target) return false;
    target.name = trimmed;
    saveRouteFavoritesList(favs);
    renderRouteFavorites();
    return true;
  }

  function deleteRouteFavorite(favId) {
    const favs = loadRouteFavorites().filter(f => f.id !== favId);
    saveRouteFavoritesList(favs);
    renderRouteFavorites();
    updateFavoriteSaveButtonsUI();
  }

  // お気に入り駅（自宅・最寄り駅1件）管理 (localStorage: jr_map_favorite_station_v1)
  const FAVORITE_STATION_STORAGE_KEY = 'jr_map_favorite_station_v1';

  function loadFavoriteStation() {
    try {
      const json = localStorage.getItem(FAVORITE_STATION_STORAGE_KEY);
      if (!json) return null;
      const parsed = JSON.parse(json);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string' || !parsed.id) {
        return null;
      }
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function getFavoriteStationObj() {
    const fav = loadFavoriteStation();
    if (!fav || !fav.id) return null;
    return (typeof STATIONS !== 'undefined' && STATIONS[fav.id]) ? STATIONS[fav.id] : null;
  }

  function saveFavoriteStation(stationOrId) {
    const st = typeof stationOrId === 'string'
      ? ((typeof STATIONS !== 'undefined' && STATIONS[stationOrId]) ? STATIONS[stationOrId] : null)
      : stationOrId;
    if (!st || !st.id) return null;
    const item = {
      id: st.id,
      name: getStationUiName(st),
      pref: st.pref || '',
      kana: st.kana || '',
      savedAt: Date.now()
    };
    try {
      localStorage.setItem(FAVORITE_STATION_STORAGE_KEY, JSON.stringify(item));
    } catch (e) {
      console.warn('Failed to save favorite station:', e);
      showToast('保存容量不足などのためお気に入り駅を保存できませんでした', 2800);
      return null;
    }
    updateFavoriteStationButtonUI();
    renderRouteFavorites();
    return item;
  }

  function clearFavoriteStation() {
    try {
      localStorage.removeItem(FAVORITE_STATION_STORAGE_KEY);
    } catch (e) {
      console.warn('Failed to clear favorite station:', e);
    }
    updateFavoriteStationButtonUI();
    renderRouteFavorites();
  }

  function updateFavoriteStationButtonUI() {
    const btn = document.getElementById('btn-toggle-favorite-station');
    if (!btn) return;
    const fav = loadFavoriteStation();
    const isSaved = !!(STATE.selectedStationId && fav && fav.id === STATE.selectedStationId);
    btn.classList.toggle('is-saved', isSaved);
    btn.setAttribute('aria-pressed', isSaved ? 'true' : 'false');
    if (isSaved) {
      btn.textContent = '★ お気に入り済';
      btn.setAttribute('aria-label', 'お気に入り駅解除');
      btn.title = 'お気に入り駅を解除';
    } else {
      btn.textContent = '☆ お気に入り駅';
      btn.setAttribute('aria-label', 'お気に入り駅登録');
      btn.title = fav && fav.name
        ? `お気に入り駅を変更（現在: ${fav.name}）`
        : '自宅・最寄り駅として登録';
    }
  }

  function renderFavoriteStationRow(favStation) {
    const container = document.getElementById('favorite-station-row');
    if (!container) return;
    container.innerHTML = '';
    if (!favStation) {
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    const itemEl = document.createElement('div');
    itemEl.className = 'route-history-item route-favorite-item favorite-station-item';

    const mainEl = document.createElement('div');
    mainEl.className = 'route-history-main';

    const titleEl = document.createElement('div');
    titleEl.className = 'route-history-title favorite-station-title';
    titleEl.textContent = `★ お気に入り駅: ${favStation.name || ''}`;

    const subParts = [favStation.pref, favStation.kana].filter(Boolean);
    if (subParts.length > 0) {
      const subEl = document.createElement('div');
      subEl.className = 'route-history-sub';
      subEl.textContent = subParts.join('・');
      mainEl.appendChild(titleEl);
      mainEl.appendChild(subEl);
    } else {
      mainEl.appendChild(titleEl);
    }

    makeKeyboardActivatable(mainEl, () => {
      if (favStation.id && STATIONS[favStation.id]) {
        selectStation(favStation.id, true);
      }
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-history-del';
    delBtn.textContent = '✕';
    delBtn.title = '解除';
    delBtn.setAttribute('aria-label', 'お気に入り駅解除');
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      clearFavoriteStation();
    });

    itemEl.appendChild(mainEl);
    itemEl.appendChild(delBtn);
    container.appendChild(itemEl);
  }

  function renderRouteFavorites() {
    const details = document.getElementById('route-favorites-details');
    const summary = document.getElementById('route-favorites-summary');
    const list = document.getElementById('route-favorites-list');
    if (!details || !summary || !list) return;

    const favs = loadRouteFavorites();
    const favStationObj = getFavoriteStationObj();
    const favStation = favStationObj
      ? {
          id: favStationObj.id,
          name: getStationUiName(favStationObj),
          pref: favStationObj.pref || '',
          kana: favStationObj.kana || ''
        }
      : null;

    renderFavoriteStationRow(favStation);

    const hasRoutes = Array.isArray(favs) && favs.length > 0;
    if (!hasRoutes && !favStation) {
      details.style.display = 'none';
      list.innerHTML = '';
      return;
    }

    details.style.display = 'block';
    if (favStation && hasRoutes) {
      summary.textContent = `★ お気に入り (${favs.length}件・駅: ${favStation.name})`;
    } else if (favStation) {
      summary.textContent = `★ お気に入り (駅: ${favStation.name})`;
    } else {
      summary.textContent = `★ お気に入り (${favs.length}件)`;
    }
    list.innerHTML = '';

    (hasRoutes ? favs : []).forEach(fav => {
      const itemEl = document.createElement('div');
      itemEl.className = 'route-history-item route-favorite-item';

      const mainEl = document.createElement('div');
      mainEl.className = 'route-history-main';

      const titleEl = document.createElement('div');
      titleEl.className = 'route-history-title';
      titleEl.textContent = fav.name || `${fav.deptName || ''}→${fav.destName || ''}`;

      const subEl = document.createElement('div');
      subEl.className = 'route-history-sub';
      const kmStr = (fav.km !== undefined && fav.km > 0) ? `${Number(fav.km).toFixed(1)}km` : '';
      const fareStr = fav.fare ? `￥${Number(fav.fare).toLocaleString()}` : '';

      let routeSummary = '';
      if (fav.mode === 'cheapest') {
        const viaList = (fav.viaNames && fav.viaNames.length > 0) ? `(${fav.viaNames.join('・')})` : '';
        routeSummary = fav.returnToStart
          ? (viaList ? `${fav.deptName}発 周遊 ${viaList}` : `${fav.deptName}発 周遊`)
          : (viaList ? `${fav.deptName}→${viaList}→${fav.destName || ''}` : `${fav.deptName}→${fav.destName || ''}`);
        const tripStr = fav.returnToStart ? '周遊' : '片道';
        subEl.textContent = ['周遊・お得', tripStr, fareStr, kmStr, routeSummary].filter(Boolean).join(' · ');
      } else {
        const viaList = (fav.viaNames && fav.viaNames.length > 0) ? `(${fav.viaNames.join('・')})` : '';
        routeSummary = viaList ? `${fav.deptName}→${viaList}→${fav.destName}` : `${fav.deptName}→${fav.destName}`;
        const modeStr = fav.mode === 'oneway' ? '重複なし' : '最短';
        const shStr = fav.useShinkansen ? '新幹線ON' : '在来線';
        subEl.textContent = [modeStr, shStr, fareStr, kmStr, routeSummary].filter(Boolean).join(' · ');
      }

      mainEl.appendChild(titleEl);
      mainEl.appendChild(subEl);
      makeKeyboardActivatable(mainEl, () => {
        applyHistoryItem(fav);
      });

      const actionsEl = document.createElement('div');
      actionsEl.className = 'route-fav-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn-history-edit';
      editBtn.textContent = '✎';
      editBtn.title = '名前変更';
      editBtn.setAttribute('aria-label', '名前変更');
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openFavoriteRenameModal(fav);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-history-del';
      delBtn.textContent = '✕';
      delBtn.title = '削除';
      delBtn.setAttribute('aria-label', '削除');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteRouteFavorite(fav.id);
      });

      actionsEl.appendChild(editBtn);
      actionsEl.appendChild(delBtn);

      itemEl.appendChild(mainEl);
      itemEl.appendChild(actionsEl);
      list.appendChild(itemEl);
    });
  }

  function setupFavoriteModalEvents() {
    const saveRouteBtn = document.getElementById('btn-save-favorite-route');
    const saveCheapestBtn = document.getElementById('btn-save-favorite-cheapest');
    if (saveRouteBtn) saveRouteBtn.addEventListener('click', () => openFavoriteSaveModal());
    if (saveCheapestBtn) saveCheapestBtn.addEventListener('click', () => openFavoriteSaveModal());

    const closeBtn = document.getElementById('btn-close-favorite-modal');
    const cancelBtn = document.getElementById('btn-cancel-favorite-modal');
    const backdrop = document.getElementById('favorite-modal-backdrop');
    const confirmBtn = document.getElementById('btn-confirm-favorite-modal');
    const input = document.getElementById('favorite-name-input');

    if (closeBtn) closeBtn.addEventListener('click', closeFavoriteSaveModal);
    if (cancelBtn) cancelBtn.addEventListener('click', closeFavoriteSaveModal);
    if (backdrop) backdrop.addEventListener('click', closeFavoriteSaveModal);
    if (confirmBtn) confirmBtn.addEventListener('click', confirmFavoriteModal);
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmFavoriteModal();
        }
      });
    }
  }

  function openFavoriteSaveModal() {
    const seed = buildCurrentFavoriteSeed();
    if (!seed) return;
    const modal = document.getElementById('favorite-save-modal');
    const titleEl = document.getElementById('favorite-modal-title');
    const input = document.getElementById('favorite-name-input');
    if (!modal || !input) return;

    ROUTE_STATE.favoriteModalMode = 'save';
    ROUTE_STATE.favoriteEditId = null;
    if (titleEl) titleEl.textContent = 'お気に入り保存';
    input.value = seed.defaultName;
    modal.style.display = 'flex';
    activateModalFocus(modal, input);
  }

  function openFavoriteRenameModal(fav) {
    if (!fav) return;
    const modal = document.getElementById('favorite-save-modal');
    const titleEl = document.getElementById('favorite-modal-title');
    const input = document.getElementById('favorite-name-input');
    if (!modal || !input) return;

    ROUTE_STATE.favoriteModalMode = 'rename';
    ROUTE_STATE.favoriteEditId = fav.id;
    if (titleEl) titleEl.textContent = 'お気に入り名変更';
    input.value = fav.name || '';
    modal.style.display = 'flex';
    activateModalFocus(modal, input);
  }

  function closeFavoriteSaveModal() {
    const modal = document.getElementById('favorite-save-modal');
    if (modal) {
      modal.style.display = 'none';
      deactivateModalFocus(modal);
    }
  }

  function confirmFavoriteModal() {
    const input = document.getElementById('favorite-name-input');
    const val = input ? input.value.trim() : '';
    if (ROUTE_STATE.favoriteModalMode === 'rename' && ROUTE_STATE.favoriteEditId) {
      if (!val) {
        if (input) input.focus();
        return;
      }
      renameRouteFavorite(ROUTE_STATE.favoriteEditId, val);
    } else {
      const saved = saveRouteFavorite(val);
      if (saved) {
        showCopyToast('お気に入りに保存しました');
      }
    }
    closeFavoriteSaveModal();
  }

  // URL同期 (ディープリンク)
  function syncRouteToUrl(result) {
    if (!result || !result.success) return;
    const params = new URLSearchParams();
    if (result.deptId) params.set('from', result.deptId);
    if (result.destId) params.set('to', result.destId);
    if (result.viaIds && result.viaIds.length > 0) {
      params.set('via', result.viaIds.join(','));
    }
    const mode = (result.options && result.options.mode)
      || (ROUTE_STATE.searchMode === 'cheapest' ? 'cheapest' : (ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest'));
    if (mode && mode !== 'shortest' && mode !== 'route') {
      params.set('mode', mode);
      if (mode === 'cheapest') {
        if (!ROUTE_STATE.cheapestReturn) params.set('ret', '0');
        if (!ROUTE_STATE.cheapestAutoOrder) params.set('auto', '0');
        if (ROUTE_STATE.cheapestPreferStopover) params.set('stopover', '1');
      }
    }
    const sh = (result.options && result.options.useShinkansen !== undefined) ? result.options.useShinkansen : ROUTE_STATE.useShinkansen;
    if (sh) {
      params.set('sh', '1');
    }
    const shsegs = (result.options && result.options.shinkansenSegments) || ROUTE_STATE.shinkansenSegments;
    if (shsegs && shsegs.length > 0) {
      const segStrs = shsegs.map(s => `${s.fromId}:${s.toId}`);
      params.set('shsegs', segStrs.join(','));
    }
    if (mode !== 'cheapest' && ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0) {
      const rangeStrs = ROUTE_STATE.stopoverRanges.map(r => `${r.fromId}:${r.toId}`);
      params.set('stopoverRange', rangeStrs.join(','));
    }
    if (mode !== 'cheapest' && ROUTE_STATE.allowOverlapAcrossSplits) {
      params.set('splitoverlap', '1');
    }
    if (mode !== 'cheapest' && ROUTE_STATE.appliedSplitPlan) {
      const spPlan = ROUTE_STATE.appliedSplitPlan;
      let spIndices = [];
      if (Array.isArray(spPlan.splitIndices) && spPlan.splitIndices.length > 0) {
        spIndices = spPlan.splitIndices;
      } else if (Array.isArray(spPlan.boundaries) && spPlan.boundaries.length >= 3) {
        spIndices = spPlan.boundaries.slice(1, -1);
      }
      if (spIndices.length > 0 && !spPlan.hasStopoverConstraint && !spPlan.usesOverlapRoute) {
        params.set('splitIdx', spIndices.join(','));
      }
    }
    const fareType = result.selectedFareType || ROUTE_STATE.currentFareType;
    if (fareType && fareType !== 'adult') {
      params.set('fare', fareType);
    }
    const query = params.toString();
    if (query) {
      window.location.replace(`#${query}`);
    } else if (window.location.hash) {
      window.location.replace('#');
    }
  }

  function restoreRouteFromUrl() {
    const hashQuery = window.location.hash && window.location.hash.length > 1
      ? window.location.hash.slice(1)
      : '';
    const params = new URLSearchParams(hashQuery || window.location.search);
    const fromId = params.get('from');
    const toId = params.get('to');
    const mode = params.get('mode');
    if (!fromId || typeof STATIONS === 'undefined') return false;
    if (mode !== 'cheapest' && !toId) return false;

    const fromSt = STATIONS[fromId];
    const toSt = toId ? STATIONS[toId] : null;
    if (!fromSt) return false;
    if (mode !== 'cheapest' && !toSt) return false;

    const deptInput = document.getElementById('route-dept-input');
    if (deptInput) setStationInputValue(deptInput, fromSt);

    const viaContainer = document.getElementById('route-via-container');
    if (viaContainer) viaContainer.innerHTML = '';
    const viaParam = params.get('via');
    if (viaParam) {
      const viaIds = viaParam.split(',').map(s => s.trim()).filter(Boolean);
      viaIds.forEach(vId => {
        const vSt = STATIONS[vId];
        if (vSt) addViaStationRow(vSt);
      });
    }

    const destInput = document.getElementById('route-dest-input');
    if (destInput && toSt) setStationInputValue(destInput, toSt);

    if (mode === 'cheapest') {
      ROUTE_STATE.searchMode = 'cheapest';
      if (params.get('ret') === '0') {
        ROUTE_STATE.cheapestReturn = false;
        const chkReturn = document.getElementById('chk-cheapest-return');
        if (chkReturn) chkReturn.checked = false;
      }
      if (params.get('auto') === '0') {
        ROUTE_STATE.cheapestAutoOrder = false;
        const chkAuto = document.getElementById('chk-cheapest-auto-order');
        if (chkAuto) chkAuto.checked = false;
      }
      if (params.get('stopover') === '1') {
        ROUTE_STATE.cheapestPreferStopover = true;
        const chkStopover = document.getElementById('chk-cheapest-prefer-stopover');
        if (chkStopover) chkStopover.checked = true;
      }
      updateRouteModeUI('cheapest', { skipReturnAutoDetect: true });
    } else if (mode === 'oneway') {
      updateRouteModeUI('oneway');
    } else {
      updateRouteModeUI('shortest');
    }

    const sh = params.get('sh');
    ROUTE_STATE.useShinkansen = (sh === '1');
    const shChk = document.getElementById('chk-use-shinkansen');
    if (shChk) shChk.checked = ROUTE_STATE.useShinkansen;

    ROUTE_STATE.shinkansenSegments = [];
    const shsegs = params.get('shsegs');
    if (shsegs) {
      const pairs = shsegs.split(',').map(p => p.trim()).filter(Boolean);
      pairs.forEach(pair => {
        const [fId, tId] = pair.split(':');
        if (fId && tId && STATIONS[fId] && STATIONS[tId]) {
          addShinkansenSegment(STATIONS[fId], STATIONS[tId]);
        }
      });
      renderShinkansenSegmentsList();
    }

    ROUTE_STATE.pendingStopoverRanges = null;
    ROUTE_STATE.pendingSplitIndices = null;
    ROUTE_STATE.pendingAllowOverlapAcrossSplits = false;
    ROUTE_STATE.pendingAutoApplyOverlapSplit = false;
    if (mode !== 'cheapest') {
      // 新キー stopoverRange を優先し、旧共有URLの stopover=from:to にも後方互換で対応
      const stopoverParam = params.get('stopoverRange') || params.get('stopover');
      if (stopoverParam && stopoverParam.includes(':')) {
        const parsedRanges = stopoverParam.split(',').map(p => p.trim()).filter(Boolean).map(pair => {
          const [fId, tId] = pair.split(':');
          return (fId && tId && STATIONS[fId] && STATIONS[tId]) ? { fromId: fId, toId: tId } : null;
        }).filter(Boolean);
        if (parsedRanges.length > 0) {
          ROUTE_STATE.pendingStopoverRanges = parsedRanges;
        }
      }
      const splitIdxParam = params.get('splitIdx');
      if (splitIdxParam) {
        const parsedIndices = splitIdxParam.split(',')
          .map(s => Number(s.trim()))
          .filter(n => Number.isInteger(n) && n > 0);
        if (parsedIndices.length > 0) {
          ROUTE_STATE.pendingSplitIndices = parsedIndices;
        }
      }
      if (params.get('splitoverlap') === '1') {
        ROUTE_STATE.pendingAllowOverlapAcrossSplits = true;
        ROUTE_STATE.pendingAutoApplyOverlapSplit = true;
      }
    }

    const fare = params.get('fare');
    if (fare === 'child' || fare === 'student') {
      ROUTE_STATE.currentFareType = fare;
      const fareBtns = document.querySelectorAll('.fare-type-btn');
      fareBtns.forEach(b => {
        if (b.getAttribute('data-type') === fare) b.classList.add('active');
        else b.classList.remove('active');
      });
    } else {
      ROUTE_STATE.currentFareType = 'adult';
    }

    toggleRoutePanel(true);
    setTimeout(() => {
      executeRouteSearch();
    }, 50);
    return true;
  }

  function setMapPickMode(enabled) {
    ROUTE_STATE.mapPickMode = !!enabled;
    if (ROUTE_STATE.mapPickMode && REACH_STATE.mapPickMode) {
      setReachMapPickMode(false);
    }
    const chk = document.getElementById('chk-map-pick-mode');
    if (chk) chk.checked = ROUTE_STATE.mapPickMode;
    const mapEl = document.getElementById('map');
    if (mapEl) {
      if (ROUTE_STATE.mapPickMode) mapEl.classList.add('is-map-pick-mode');
      else if (!REACH_STATE.mapPickMode) mapEl.classList.remove('is-map-pick-mode');
    }
    const banner = document.getElementById('map-pick-banner');
    if (banner) {
      const txtEl = banner.querySelector('.map-pick-banner-text');
      if (ROUTE_STATE.mapPickMode) {
        if (txtEl) txtEl.textContent = '地図の駅をクリックして経路に追加中';
        banner.style.display = 'flex';
      } else if (!REACH_STATE.mapPickMode) {
        banner.style.display = 'none';
      }
    }
  }

  function toggleRoutePanel(forceOpen) {
    const panel = document.getElementById('route-panel');
    const toggleBtn = document.getElementById('btn-toggle-route');
    if (!panel) return;

    if (forceOpen === undefined) {
      ROUTE_STATE.isOpen = !ROUTE_STATE.isOpen;
    } else {
      ROUTE_STATE.isOpen = !!forceOpen;
    }

    if (ROUTE_STATE.isOpen) {
      if (REACH_STATE.isOpen || isReachMapActive()) {
        toggleReachPanel(false);
      }
      closeStationSheet({ skipRouteResume: true });
      panel.classList.remove('is-suspended');
      delete panel.dataset.suspendedSnap;
      panel.style.display = 'flex';
      if (toggleBtn) toggleBtn.classList.add('active');

      if (window.innerWidth <= 768) {
        const isActionEditing = panel.dataset.actionEditing === 'true';
        if (ROUTE_STATE.lastResult && !isActionEditing) {
          panel.classList.add('has-result');
          panel.classList.remove('is-editing');
          restoreRouteSheetHalfNoFlicker();
        } else {
          panel.style.transform = '';
          panel.style.transition = '';
          delete panel.dataset.currentY;
        }
        delete panel.dataset.actionEditing;
      }

      if (ROUTE_STATE.lastResult) {
        fitTicketRowWidth();
        fitTicketViaWidth(ROUTE_STATE.lastResult.marsString || '(直通)');
        fitValidityWidth();
        fitStopoverWidth();
      }

      // 新幹線候補チップを最新の入力/探索ルートに合わせて更新
      updateShinkansenCandidateChips();

      // PC幅（window.innerWidth > 768）のときだけ自動フォーカス（スマホでの仮想キーボード自動起動を防止）
      if (window.innerWidth > 768) {
        setTimeout(() => {
          const deptInput = document.getElementById('route-dept-input');
          const destInput = document.getElementById('route-dest-input');
          if (deptInput && !deptInput.value.trim()) {
            deptInput.focus();
          } else if (destInput && !destInput.value.trim()) {
            destInput.focus();
          } else if (deptInput) {
            deptInput.focus();
            deptInput.select();
          }
        }, 50);
      }
    } else {
      if (ROUTE_STATE.mapPickMode) {
        setMapPickMode(false);
      }
      hideTicketViaTooltip();
      panel.style.display = 'none';
      panel.style.transform = '';
      panel.style.transition = '';
      panel.classList.remove('is-suspended');
      delete panel.dataset.suspendedSnap;
      delete panel.dataset.actionEditing;
      delete panel.dataset.currentY;
      if (toggleBtn) toggleBtn.classList.remove('active');
    }
  }

  function getDeptStation() {
    const deptInput = document.getElementById('route-dept-input');
    if (!deptInput) return null;
    const directId = deptInput.getAttribute('data-id');
    if (directId && STATIONS[directId]) {
      return STATIONS[directId];
    }
    const val = deptInput.value.trim();
    if (!val) return null;
    const matches = searchStations(val, 1);
    return matches.length > 0 ? matches[0] : null;
  }

  function setupStationSuggest(inputEl, dropdownEl, onSelectCallback, getRefStationCallback = null, options = {}) {
    if (!inputEl || !dropdownEl) return;

    attachAutoSelectOnFocus(inputEl);

    let selectedIndex = -1;
    let currentMatches = [];
    let isFavoriteCandidate = false;

    dropdownEl.addEventListener('mousedown', (e) => {
      // ドロップダウン項目クリック時に input の blur が先行して click を阻害するのを防ぐ
      e.preventDefault();
    });

    function showFavoriteCandidateIfEmpty() {
      if (!options.showFavoriteWhenEmpty) return false;
      if (inputEl.value.trim()) return false;
      const favSt = getFavoriteStationObj();
      if (!favSt) {
        isFavoriteCandidate = false;
        currentMatches = [];
        selectedIndex = -1;
        dropdownEl.style.display = 'none';
        return false;
      }

      isFavoriteCandidate = true;
      currentMatches = [favSt];
      selectedIndex = -1;
      dropdownEl.innerHTML = '';

      const item = document.createElement('div');
      item.className = 'suggest-item suggest-item-favorite';

      const nameEl = document.createElement('span');
      nameEl.className = 'suggest-st-name';
      const starEl = document.createElement('span');
      starEl.className = 'suggest-fav-star';
      starEl.textContent = '★';
      nameEl.appendChild(starEl);
      nameEl.appendChild(document.createTextNode(getStationUiName(favSt)));

      const metaEl = document.createElement('span');
      metaEl.className = 'suggest-st-meta';
      const badgeEl = document.createElement('span');
      badgeEl.className = 'suggest-fav-badge';
      badgeEl.textContent = 'お気に入り';
      metaEl.appendChild(badgeEl);
      metaEl.appendChild(document.createTextNode(`${favSt.pref}・${favSt.kana}`));

      item.appendChild(nameEl);
      item.appendChild(metaEl);

      item.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectCallback(favSt);
        isFavoriteCandidate = false;
        dropdownEl.style.display = 'none';
      });

      dropdownEl.appendChild(item);
      dropdownEl.style.display = 'block';
      return true;
    }

    function updateHighlight() {
      const items = dropdownEl.querySelectorAll('.suggest-item');
      items.forEach((item, idx) => {
        if (idx === selectedIndex) {
          item.classList.add('selected');
          item.scrollIntoView({ block: 'nearest' });
        } else {
          item.classList.remove('selected');
        }
      });
    }

    inputEl.addEventListener('focus', () => {
      showFavoriteCandidateIfEmpty();
    });

    inputEl.addEventListener('click', () => {
      showFavoriteCandidateIfEmpty();
    });

    inputEl.addEventListener('input', () => {
      inputEl.removeAttribute('data-id');
      const q = inputEl.value.trim();
      selectedIndex = -1;
      currentMatches = [];
      isFavoriteCandidate = false;

      if (!q) {
        if (!showFavoriteCandidateIfEmpty()) {
          dropdownEl.style.display = 'none';
        }
        return;
      }

      const refSt = getRefStationCallback ? getRefStationCallback() : null;
      currentMatches = searchStations(q, 8, refSt);

      if (currentMatches.length === 0) {
        dropdownEl.innerHTML = '<div style="padding:8px 12px;color:#94a3b8;font-size:12px;">該当駅なし</div>';
        dropdownEl.style.display = 'block';
        return;
      }

      dropdownEl.innerHTML = '';
      currentMatches.forEach((st, idx) => {
        const item = document.createElement('div');
        item.className = 'suggest-item' + (idx === 0 ? ' selected' : '');
        item.innerHTML = `
          <span class="suggest-st-name">${escapeHtml(getStationUiName(st))}</span>
          <span class="suggest-st-meta">${escapeHtml(st.pref || '')}・${escapeHtml(st.kana || '')}</span>
        `;
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          onSelectCallback(st);
          dropdownEl.style.display = 'none';
        });
        dropdownEl.appendChild(item);
      });

      selectedIndex = 0; // 先頭候補をデフォルトで選択状態に
      dropdownEl.style.display = 'block';
      if (!options.skipRouteMark) markInputChanged();
    });

    inputEl.addEventListener('blur', () => {
      const rawVal = inputEl.value.trim();
      if (rawVal && !inputEl.getAttribute('data-id')) {
        const uniqueMatch = findUniqueExactStationMatch(rawVal);
        if (uniqueMatch) {
          onSelectCallback(uniqueMatch);
        }
      }
      isFavoriteCandidate = false;
      dropdownEl.style.display = 'none';
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const isDropdownOpen = dropdownEl.style.display !== 'none' && currentMatches.length > 0;

      if (e.key === 'ArrowDown') {
        if (isDropdownOpen) {
          e.preventDefault();
          selectedIndex = (selectedIndex + 1) % currentMatches.length;
          updateHighlight();
        }
      } else if (e.key === 'ArrowUp') {
        if (isDropdownOpen) {
          e.preventDefault();
          selectedIndex = (selectedIndex - 1 + currentMatches.length) % currentMatches.length;
          updateHighlight();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (isDropdownOpen && selectedIndex >= 0 && selectedIndex < currentMatches.length) {
          const targetSt = currentMatches[selectedIndex];
          onSelectCallback(targetSt);
        } else {
          const val = inputEl.value.trim();
          if (val && !inputEl.getAttribute('data-id')) {
            const refSt = getRefStationCallback ? getRefStationCallback() : null;
            const matched = findStationByName(val, refSt);
            if (matched) {
              onSelectCallback(matched);
            }
          }
        }
        dropdownEl.style.display = 'none';

        if (typeof options.onEnterAfterSelect === 'function') {
          options.onEnterAfterSelect(inputEl);
          return;
        }

        const deptInput = document.getElementById('route-dept-input');
        const destInput = document.getElementById('route-dest-input');
        const viaInputs = Array.from(document.querySelectorAll('.route-via-input'));
        const searchBtn = document.getElementById('btn-search-route');

        const isCheapest = ROUTE_STATE.searchMode === 'cheapest';
        const isCheapestReturn = isCheapest && ROUTE_STATE.cheapestReturn;
        const destRow = document.querySelector('.route-input-row.dest-row');
        const isDestRowVisible = !!(destInput && (!destRow || destRow.style.display !== 'none'));

        const hasDept = !!(deptInput && (deptInput.getAttribute('data-id') || deptInput.value.trim()));
        const hasDest = !!(!isCheapestReturn && isDestRowVisible && (destInput.getAttribute('data-id') || destInput.value.trim()));

        if (isCheapest) {
          // 最安きっぷモード: 入力中の勝手な自動暴発を防止し、順次フォーカス移動
          if (inputEl === deptInput) {
            if (viaInputs.length > 0) {
              viaInputs[0].focus();
            } else if (isDestRowVisible && destInput) {
              destInput.focus();
            } else if (searchBtn) {
              searchBtn.focus();
            }
          } else if (inputEl.classList.contains('route-via-input')) {
            const currentIdx = viaInputs.indexOf(inputEl);
            if (currentIdx >= 0 && currentIdx < viaInputs.length - 1) {
              viaInputs[currentIdx + 1].focus();
            } else if (!isCheapestReturn && isDestRowVisible && destInput && (!destInput.getAttribute('data-id') && !destInput.value.trim())) {
              destInput.focus();
            } else if (searchBtn) {
              searchBtn.focus();
            }
          } else if (inputEl === destInput) {
            if (searchBtn) searchBtn.focus();
          }
        } else {
          // 通常経路探索モード: 確定と次ステップをワンアクションで実行
          if (inputEl === deptInput) {
            if (hasDept && hasDest) {
              executeRouteSearch();
            } else if (!hasDest && isDestRowVisible && destInput) {
              destInput.focus();
            }
          } else if (inputEl.classList.contains('route-via-input')) {
            const currentIdx = viaInputs.indexOf(inputEl);
            if (currentIdx >= 0 && currentIdx < viaInputs.length - 1) {
              viaInputs[currentIdx + 1].focus();
            } else if (!hasDest && isDestRowVisible && destInput) {
              destInput.focus();
            } else if (hasDept && hasDest) {
              executeRouteSearch();
            } else if (!hasDept && deptInput) {
              deptInput.focus();
            }
          } else if (inputEl === destInput) {
            if (hasDept && hasDest) {
              executeRouteSearch();
            } else if (!hasDept && deptInput) {
              deptInput.focus();
            }
          }
        }
      } else if (e.key === 'Tab') {
        if (!e.shiftKey) {
          if (isDropdownOpen && currentMatches.length > 0 && (!isFavoriteCandidate || selectedIndex >= 0)) {
            const targetSt = (selectedIndex >= 0 && selectedIndex < currentMatches.length)
              ? currentMatches[selectedIndex]
              : currentMatches[0];
            onSelectCallback(targetSt);
          }
          isFavoriteCandidate = false;
          dropdownEl.style.display = 'none';

          const deptInput = document.getElementById('route-dept-input');
          const destInput = document.getElementById('route-dest-input');
          const destRow = document.querySelector('.route-input-row.dest-row');
          const isDestRowVisible = !!(destInput && (!destRow || destRow.style.display !== 'none'));
          const searchBtn = document.getElementById('btn-search-route');
          const viaInputs = Array.from(document.querySelectorAll('.route-via-input'));

          if (inputEl === deptInput) {
            e.preventDefault();
            if (viaInputs.length > 0) {
              viaInputs[0].focus();
            } else if (isDestRowVisible) {
              destInput.focus();
            } else if (searchBtn) {
              searchBtn.focus();
            }
          } else if (inputEl === destInput) {
            e.preventDefault();
            const newRow = addViaStationRow();
            markInputChanged();
            if (newRow) {
              const nextInput = newRow.querySelector('.route-via-input');
              if (nextInput) nextInput.focus();
            }
          } else if (inputEl.classList.contains('route-via-input')) {
            e.preventDefault();
            const isFilled = !!(inputEl.getAttribute('data-id') || inputEl.value.trim());
            const currentIdx = viaInputs.indexOf(inputEl);
            if (isFilled) {
              if (currentIdx === viaInputs.length - 1) {
                const newRow = addViaStationRow();
                markInputChanged();
                if (newRow) {
                  const nextInput = newRow.querySelector('.route-via-input');
                  if (nextInput) nextInput.focus();
                }
              } else if (currentIdx >= 0 && currentIdx < viaInputs.length - 1) {
                viaInputs[currentIdx + 1].focus();
              } else if (isDestRowVisible) {
                destInput.focus();
              } else if (searchBtn) {
                searchBtn.focus();
              }
            } else {
              if (isDestRowVisible) {
                destInput.focus();
              } else if (searchBtn) {
                searchBtn.focus();
              }
            }
          }
        } else {
          dropdownEl.style.display = 'none';
          const deptInput = document.getElementById('route-dept-input');
          const destInput = document.getElementById('route-dest-input');
          const viaInputs = Array.from(document.querySelectorAll('.route-via-input'));

          if (inputEl === destInput) {
            e.preventDefault();
            if (viaInputs.length > 0) {
              viaInputs[viaInputs.length - 1].focus();
            } else if (deptInput) {
              deptInput.focus();
            }
          } else if (inputEl.classList.contains('route-via-input')) {
            e.preventDefault();
            const currentIdx = viaInputs.indexOf(inputEl);
            if (currentIdx > 0) {
              viaInputs[currentIdx - 1].focus();
            } else if (deptInput) {
              deptInput.focus();
            }
          }
        }
      } else if (e.key === 'Escape') {
        if (isDropdownOpen) {
          e.preventDefault();
          dropdownEl.style.display = 'none';
        }
      }
    });

    document.addEventListener('click', (e) => {
      const clearBtn = inputEl.parentElement ? inputEl.parentElement.querySelector('.btn-input-clear') : null;
      if (!inputEl.contains(e.target) && !dropdownEl.contains(e.target) && !(clearBtn && clearBtn.contains(e.target))) {
        dropdownEl.style.display = 'none';
      }
    });
  }

  function updateSheetRouteActionButtons() {
    const isCheapest = (ROUTE_STATE.searchMode === 'cheapest');
    const isReturn = (isCheapest && ROUTE_STATE.cheapestReturn);
    const sheetSetDest = document.getElementById('btn-set-dest');
    const sheetAddVia = document.getElementById('btn-add-via');
    if (sheetAddVia) {
      sheetAddVia.textContent = isCheapest ? '行きたい駅追加' : '経由追加';
    }
    if (sheetSetDest) {
      sheetSetDest.style.display = isReturn ? 'none' : '';
    }
  }

  function updateRouteModeUI(mode, opts = {}) {
    const prevMode = ROUTE_STATE.searchMode;
    // 後方互換: 'shortest' / 'oneway' は 2モード体制の 'route' へ正規化
    if (mode === 'shortest') {
      ROUTE_STATE.requireOneWay = false;
      mode = 'route';
    } else if (mode === 'oneway') {
      ROUTE_STATE.requireOneWay = true;
      mode = 'route';
    } else if (mode !== 'cheapest') {
      mode = 'route';
    }

    ROUTE_STATE.searchMode = mode;
    const modeBtns = document.querySelectorAll('.route-mode-btn');
    modeBtns.forEach(b => {
      if (b.getAttribute('data-mode') === mode) {
        b.classList.add('active');
      } else {
        b.classList.remove('active');
      }
    });

    const singleOptsRow = document.getElementById('route-single-options-row');
    const chkRequireOneWay = document.getElementById('chk-require-oneway');
    if (chkRequireOneWay) {
      chkRequireOneWay.checked = !!ROUTE_STATE.requireOneWay;
    }

    const lblUseShinkansen = document.getElementById('lbl-use-shinkansen');
    const cheapestOptsRow = document.getElementById('cheapest-options-row');
    const toggleShinkansenBtn = document.getElementById('btn-toggle-shinkansen-segments');
    const shinkansenSegsPanel = document.getElementById('shinkansen-segments-panel');
    const destRow = document.querySelector('.route-input-row.dest-row');
    const swapRow = document.querySelector('.route-swap-row');
    const destInput = document.getElementById('route-dest-input');
    const addViaBtn = document.getElementById('btn-add-via-field');
    const viaContainer = document.getElementById('route-via-container');
    const sameStationsBtn = document.getElementById('btn-same-stations');

    // 一周ボタンの表示制御（最安きっぷモードでは非表示・周遊チェックに一本化）
    if (sameStationsBtn) {
      sameStationsBtn.style.display = (mode === 'cheapest') ? 'none' : '';
    }

    const modeHint = document.getElementById('route-mode-hint');
    if (modeHint) {
      modeHint.textContent = (mode === 'cheapest')
        ? '複数駅を巡る一筆書き・分岐往復・延長買い等を自動提案'
        : '指定ルートの運賃・マルス券面・分割比較を確認';
    }

    // 駅詳細シートのアクションボタン連動
    updateSheetRouteActionButtons();

    if (mode === 'cheapest') {
      if (singleOptsRow) singleOptsRow.style.display = 'none';
      if (lblUseShinkansen) lblUseShinkansen.style.display = 'none';
      if (cheapestOptsRow) cheapestOptsRow.style.display = 'flex';
      if (toggleShinkansenBtn) toggleShinkansenBtn.style.display = 'none';
      if (shinkansenSegsPanel) shinkansenSegsPanel.style.display = 'none';
      if (addViaBtn) addViaBtn.textContent = '＋ 行きたい駅追加';

      const splitActionBar = document.getElementById('route-split-action-bar');
      if (splitActionBar) splitActionBar.style.display = 'none';
      const splitPanel = document.getElementById('route-split-panel');
      if (splitPanel) splitPanel.style.display = 'none';
      const overlapGuide = document.getElementById('route-overlap-guide');
      if (overlapGuide) overlapGuide.style.display = 'none';

      // 経路検索から切替時、既に着駅が入っていて経由駅が空なら片道設定を維持して着駅を隠さない
      if (!opts.skipReturnAutoDetect && prevMode !== 'cheapest') {
        const hasDest = !!(destInput && (destInput.getAttribute('data-id') || destInput.value.trim()));
        const hasVia = !!(viaContainer && Array.from(viaContainer.querySelectorAll('.route-via-input')).some(inp => inp.getAttribute('data-id') || inp.value.trim()));
        if (hasDest && !hasVia && ROUTE_STATE.cheapestReturn) {
          ROUTE_STATE.cheapestReturn = false;
          const chkReturn = document.getElementById('chk-cheapest-return');
          if (chkReturn) chkReturn.checked = false;
        }
      }

      const isReturn = ROUTE_STATE.cheapestReturn;
      if (destRow) destRow.style.display = isReturn ? 'none' : 'flex';
      if (swapRow) swapRow.style.display = isReturn ? 'none' : 'flex';
      if (destInput) destInput.placeholder = '着駅名（空欄なら最終訪問駅）';
    } else {
      if (singleOptsRow) singleOptsRow.style.display = 'flex';
      if (lblUseShinkansen) lblUseShinkansen.style.display = '';
      if (cheapestOptsRow) cheapestOptsRow.style.display = 'none';
      if (toggleShinkansenBtn) toggleShinkansenBtn.style.display = '';
      if (addViaBtn) addViaBtn.textContent = '＋ 経由駅追加';
      if (destRow) destRow.style.display = 'flex';
      if (swapRow) swapRow.style.display = 'flex';
      if (destInput) destInput.placeholder = '着駅名 (例: 新宿)';

      const cheapestContainer = document.getElementById('cheapest-plan-container');
      if (cheapestContainer) cheapestContainer.style.display = 'none';
      updateRouteSplitActionBar(ROUTE_STATE.baseRouteResult);
    }

    updateViaStationNumbers();
    syncAllInputClearButtons();
    markInputChanged();
  }

  function updateViaStationNumbers() {
    const container = document.getElementById('route-via-container');
    if (!container) return;
    const isCheapest = (ROUTE_STATE.searchMode === 'cheapest');
    const rows = container.querySelectorAll('.route-input-row.via-row');

    rows.forEach((row, idx) => {
      const icon = row.querySelector('.via-icon');
      if (icon) {
        icon.textContent = isCheapest ? `行${idx + 1}` : (rows.length > 1 ? `経${idx + 1}` : '経');
      }
      const inp = row.querySelector('.route-via-input');
      if (inp) {
        inp.placeholder = isCheapest ? '行きたい駅名 (例: 金沢)' : '経由駅名 (例: 熱海)';
      }
      const disableRemove = isCheapest && ROUTE_STATE.cheapestReturn && rows.length <= 1;
      const removeBtn = row.querySelector('.btn-remove-via');
      if (removeBtn) {
        removeBtn.disabled = disableRemove;
        removeBtn.classList.toggle('is-disabled', disableRemove);
        removeBtn.title = disableRemove ? '周遊モードでは1駅以上の指定が必要です' : '削除';
      }
    });
  }

  function addViaStationRow(initialStation = null) {
    const container = document.getElementById('route-via-container');
    if (!container) return;

    const isCheapest = (ROUTE_STATE.searchMode === 'cheapest');
    const rowId = 'via-row-' + Date.now() + '-' + Math.floor(Math.random() * 1000);
    const row = document.createElement('div');
    row.className = 'route-input-row via-row';
    row.id = rowId;

    row.innerHTML = `
      <div class="route-drag-handle" title="ドラッグまたは Alt+↑/↓ で並び替え" aria-label="並び替え" draggable="true">⠿</div>
      <span class="route-node-icon via-icon">${isCheapest ? '行' : '経'}</span>
      <div class="route-field-wrapper">
        <input type="text" class="route-station-input route-via-input" placeholder="${isCheapest ? '行きたい駅名 (例: 金沢)' : '経由駅名 (例: 熱海)'}" autocomplete="off">
        <button type="button" class="btn-input-clear" aria-label="消去" tabindex="-1">✕</button>
        <div class="route-suggest-dropdown" style="display:none;"></div>
      </div>
      <button type="button" class="btn-remove-via" title="この行を削除" aria-label="この行を削除" tabindex="-1">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6"/></svg>
      </button>
    `;

    const input = row.querySelector('.route-via-input');
    const dropdown = row.querySelector('.route-suggest-dropdown');
    const clearBtn = row.querySelector('.btn-input-clear');
    const removeBtn = row.querySelector('.btn-remove-via');
    if (input) attachStationGhostOverlay(input);

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        clearStationInputValue(input);
        if (input) input.focus();
        markInputChanged();
      });
    }

    if (input) {
      input.addEventListener('input', () => syncInputClearButton(input));
    }

    if (removeBtn) {
      removeBtn.addEventListener('click', () => {
        const rows = container.querySelectorAll('.route-input-row.via-row');
        if (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestReturn && rows.length <= 1) {
          return;
        }
        container.removeChild(row);
        updateViaStationNumbers();
        updateShinkansenCandidateChips();
        markInputChanged();
      });
    }

    // キーボード操作: Backspaceで空行削除
    if (input) {
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !input.value) {
          e.preventDefault();
          const rows = container.querySelectorAll('.route-input-row.via-row');
          const prevRow = row.previousElementSibling;
          const prevInput = prevRow ? prevRow.querySelector('.route-station-input') : document.getElementById('route-dept-input');
          if (ROUTE_STATE.searchMode === 'cheapest' && ROUTE_STATE.cheapestReturn && rows.length <= 1) {
            if (prevInput) prevInput.focus();
            return;
          }
          container.removeChild(row);
          updateViaStationNumbers();
          markInputChanged();
          if (prevInput) {
            prevInput.focus();
          }
        }
      });
    }

    // 全行共通のドラッグ＆ドロップおよび Alt+↑/↓ 並び替え
    setupStationRowDragAndDrop(row);

    setupStationSuggest(input, dropdown, (st) => {
      setStationInputValue(input, st);
      updateShinkansenCandidateChips();
      markInputChanged();
    }, () => getDeptStation());

    if (typeof initialStation === 'string') {
      input.value = initialStation;
    } else if (initialStation) {
      setStationInputValue(input, initialStation);
    }

    container.appendChild(row);
    updateViaStationNumbers();
    syncInputClearButton(input);

    if (!initialStation) {
      input.focus();
    }
    return row;
  }

  function resolveStation(inputEl, refSt = null) {
    if (!inputEl) return null;
    const directId = inputEl.getAttribute('data-id');
    if (directId && STATIONS[directId]) {
      return STATIONS[directId];
    }
    const val = inputEl.value.trim();
    if (!val) return null;
    return findStationByName(val, refSt);
  }

  function findStationByName(query, refSt = null) {
    if (!query) return null;
    const { nameQuery, prefFilter } = normalizeStationSearchQuery(query);
    if (!nameQuery) return null;

    // 1. 括弧付き表記からの逆引き (例: "郡山（福島）", "郡山(福島)", "郡山（福島県）")
    if (prefFilter) {
      for (const id in STATIONS) {
        const st = STATIONS[id];
        const stNameNorm = st._nameNorm || normalizeStationText(st.name);
        if (stNameNorm === nameQuery) {
          const stPrefAbbr = normalizeStationText(getPrefAbbr(st.pref));
          const stPrefFull = normalizeStationText(st.pref);
          if (stPrefAbbr === prefFilter || stPrefFull.includes(prefFilter) || prefFilter.includes(stPrefAbbr)) {
            return st;
          }
        }
      }
    }

    // 2. STATIONSの完全一致（正規化後の駅名そのもの）
    const exactMatches = Object.values(STATIONS).filter(s => (s._nameNorm || normalizeStationText(s.name)) === nameQuery);
    if (exactMatches.length === 1) {
      return exactMatches[0];
    } else if (exactMatches.length > 1) {
      if (refSt && refSt.lat != null && refSt.lng != null) {
        exactMatches.sort((a, b) => {
          const dA = Math.hypot(a.lat - refSt.lat, a.lng - refSt.lng);
          const dB = Math.hypot(b.lat - refSt.lat, b.lng - refSt.lng);
          return dA - dB;
        });
      }
      return exactMatches[0];
    }

    // 3. searchStations によるスコア検索
    const matches = searchStations(query, 1, refSt);
    return matches.length > 0 ? matches[0] : null;
  }

  function executeRouteSearch() {
    if (REACH_STATE.isOpen || isReachMapActive()) {
      toggleReachPanel(false);
    }
    resetSameFareAreaOverlay();
    clearRouteResultStale();
    const errorMsg = document.getElementById('route-error-msg');
    const resultContainer = document.getElementById('route-result-container');
    const cheapestContainer = document.getElementById('cheapest-plan-container');
    const splitPanel = document.getElementById('route-split-panel');
    const overlapGuide = document.getElementById('route-overlap-guide');
    if (errorMsg) errorMsg.style.display = 'none';
    if (resultContainer) resultContainer.style.display = 'none';
    if (cheapestContainer) cheapestContainer.style.display = 'none';
    if (splitPanel) splitPanel.style.display = 'none';
    if (overlapGuide) overlapGuide.style.display = 'none';

    const deptInput = document.getElementById('route-dept-input');
    const destInput = document.getElementById('route-dest-input');
    const deptSt = resolveStation(deptInput);

    if (!deptSt) {
      showRouteError('発駅を正しく入力してください。');
      deptInput.focus();
      return;
    }

    // 経由駅（最安きっぷモードでは「行きたい駅」）のリストを取得
    const viaInputs = document.querySelectorAll('.route-via-input');
    const viaStIds = [];
    for (let i = 0; i < viaInputs.length; i++) {
      const vInput = viaInputs[i];
      if (!vInput.value.trim()) continue;
      const vSt = resolveStation(vInput, deptSt);
      if (!vSt) {
        showRouteError((ROUTE_STATE.searchMode === 'cheapest' ? '行きたい駅「' : '経由駅「') + `${vInput.value}」が見つかりません。`);
        vInput.focus();
        return;
      }
      viaStIds.push(vSt.id);
    }

    // --- 最安きっぷ (自動最適化) モードの分岐 ---
    if (ROUTE_STATE.searchMode === 'cheapest') {
      let destSt = null;
      if (!ROUTE_STATE.cheapestReturn) {
        if (destInput && destInput.value.trim()) {
          destSt = resolveStation(destInput, deptSt);
          if (!destSt) {
            showRouteError('到着駅「' + destInput.value.trim() + '」が見つかりません。');
            destInput.focus();
            return;
          }
        } else {
          destSt = null;
        }
      }

      if (viaStIds.length === 0 && (!destSt || ROUTE_STATE.cheapestReturn)) {
        showRouteError(ROUTE_STATE.cheapestReturn ? '行きたい駅を1つ以上指定してください。' : '到着駅または行きたい駅を指定してください。');
        return;
      }
      if (!window.JR_OPTIMIZER_ENGINE) {
        showRouteError('最安乗車券最適化エンジンが読み込まれていません。');
        return;
      }

      const searchBtn = document.getElementById('btn-search-route');
      const originalBtnText = searchBtn ? searchBtn.textContent : '経路探索';
      if (searchBtn) {
        searchBtn.disabled = true;
        searchBtn.textContent = '計算中...';
      }

      setTimeout(() => {
        try {
          const optOptions = {
            returnToStart: ROUTE_STATE.cheapestReturn,
            destId: ROUTE_STATE.cheapestReturn ? null : (destSt ? destSt.id : null),
            keepOrder: !ROUTE_STATE.cheapestAutoOrder,
            preferStopover: ROUTE_STATE.cheapestPreferStopover,
            useShinkansen: false, // 最安きっぷでは新幹線利用を自動判定（在来線基調＋分断区間・単独駅・近郊解除のみ自動使用）
            fareType: ROUTE_STATE.currentFareType,
            maxPlans: 3
          };

          const optimizerResult = window.JR_OPTIMIZER_ENGINE.findCheapestTicketPlan(deptSt.id, viaStIds, optOptions);

          if (!optimizerResult || !optimizerResult.plans || optimizerResult.plans.length === 0) {
            showRouteError('最安乗車券プランが見つかりませんでした。出発駅や行きたい駅の設定をご確認ください。');
            return;
          }

          ROUTE_STATE.cheapestPlanResult = optimizerResult;
          ROUTE_STATE.activePlanIdx = 0;
          ROUTE_STATE.activeTicketIdx = 0;

          // URL同期 & 探索履歴保存
          syncRouteToUrl({
            success: true,
            deptId: deptSt.id,
            destId: destSt ? destSt.id : deptSt.id,
            viaIds: viaStIds,
            options: { mode: 'cheapest', useShinkansen: false }
          });
          saveRouteHistory({
            success: true,
            deptId: deptSt.id,
            destId: destSt ? destSt.id : null,
            viaIds: viaStIds,
            plans: optimizerResult.plans
          });

          renderCheapestPlanResult(optimizerResult, 0, 0);

          // スマホ結果表示モード (ボトムシート Half 展開 & サマリーバー更新)
          const routePanel = document.getElementById('route-panel');
          if (routePanel) {
            if (window.innerWidth <= 768) {
              routePanel.classList.add('has-result');
              const summaryText = document.getElementById('route-summary-text');
              if (summaryText) {
                const viaNames = viaStIds.map(id => STATIONS[id] ? getStationUiName(STATIONS[id]) : '').filter(Boolean);
                let text = `${getStationUiName(deptSt)} → `;
                if (viaNames.length > 0) {
                  text += `(${viaNames.join('・')}) → `;
                }
                text += ROUTE_STATE.cheapestReturn ? `${getStationUiName(deptSt)} (周遊)` : (destSt ? getStationUiName(destSt) : '');
                summaryText.textContent = text;
                summaryText.title = text;
              }
              restoreRouteSheetHalfNoFlicker();
            } else {
              routePanel.classList.remove('has-result', 'mobile-sheet-half', 'mobile-sheet-full', 'mobile-sheet-mini', 'is-editing');
              routePanel.style.transform = '';
              routePanel.style.transition = '';
            }
          }
        } catch (err) {
          console.error('Cheapest ticket plan calculation error:', err);
          showRouteError('計算中にエラーが発生しました。');
        } finally {
          if (searchBtn) {
            searchBtn.textContent = originalBtnText;
            setSearchButtonEnabled(false);
          }
        }
      }, 20);

      return;
    }

    const destSt = resolveStation(destInput, deptSt);
    if (!destSt) {
      showRouteError('着駅を正しく入力してください。');
      destInput.focus();
      return;
    }

    // 発駅と着駅が同一の場合 (一周環状ルート等) の検証
    if (deptSt.id === destSt.id && viaStIds.length === 0) {
      showRouteError('発駅と着駅が同じ場合は、経由駅を1つ以上指定してください（例：一周ルート）。');
      return;
    }

    if (!window.JR_ROUTE_ENGINE) {
      showRouteError('経路探索エンジンが読み込まれていません。');
      return;
    }

    // 特定新幹線区間の設定
    const shSegs = ROUTE_STATE.shinkansenSegments || [];
    const engineSearchMode = ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest';

    const prevAllowOverlapSeed = (ROUTE_STATE.pendingAllowOverlapAcrossSplits !== null && ROUTE_STATE.pendingAllowOverlapAcrossSplits !== undefined)
      ? !!ROUTE_STATE.pendingAllowOverlapAcrossSplits
      : !!ROUTE_STATE.allowOverlapAcrossSplits;
    ROUTE_STATE.pendingAllowOverlapAcrossSplits = null;
    const shouldAutoApplyOverlap = !!ROUTE_STATE.pendingAutoApplyOverlapSplit;
    ROUTE_STATE.pendingAutoApplyOverlapSplit = false;

    const options = {
      useShinkansen: ROUTE_STATE.useShinkansen,
      searchMode: engineSearchMode,
      shinkansenSegments: shSegs,
      forceShinkansenOnlyInSegments: (shSegs.length > 0)
    };

    let result = window.JR_ROUTE_ENGINE.searchMarsRoute(deptSt.id, viaStIds, destSt.id, options);
    if ((!result || !result.success) && prevAllowOverlapSeed && window.JR_ROUTE_ENGINE.buildLegwiseShortestRoute) {
      const legwiseFallback = window.JR_ROUTE_ENGINE.buildLegwiseShortestRoute(deptSt.id, viaStIds, destSt.id, options);
      if (legwiseFallback && legwiseFallback.success) {
        result = legwiseFallback;
      }
    }

    if (!result || !result.success) {
      showRouteError((result && result.error) || '指定された区間のルートが見つかりませんでした。経由駅や新幹線利用の設定をご確認ください。');
      return;
    }

    ROUTE_STATE.allowOverlapAcrossSplits = isOverlapSplitEligible(result) ? prevAllowOverlapSeed : false;

    const prevStopoverSeed = ROUTE_STATE.pendingStopoverRanges ||
      ((ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0)
        ? ROUTE_STATE.stopoverRanges.map(r => ({ fromId: r.fromId, toId: r.toId }))
        : null);
    ROUTE_STATE.pendingStopoverRanges = null;
    ROUTE_STATE.stopoverRanges = [];
    ROUTE_STATE.stopoverInfeasibleReason = null;
    ROUTE_STATE.stopoverLastFeedback = null;
    ROUTE_STATE.unconstrainedSplitFare = null;

    ROUTE_STATE.baseRouteResult = result;
    ROUTE_STATE.lastResult = result;
    ROUTE_STATE.routeSplitResult = null;
    ROUTE_STATE.allSplitsResult = null;
    ROUTE_STATE.appliedSplitPlan = null;
    ROUTE_STATE.activeSplitIdx = -1;
    ROUTE_STATE.activeSplitTicketIdx = 0;
    ROUTE_STATE.splitModalSelectedLevelIdx = 0;
    ROUTE_STATE.splitModalSelectedPatternIdx = 0;
    ROUTE_STATE.splitModalExpandedLevels.clear();
    ROUTE_STATE.splitModalManualIndices = [];
    ROUTE_STATE.splitModalManualCache.clear();

    if (cheapestContainer) cheapestContainer.style.display = 'none';

    if (prevStopoverSeed && prevStopoverSeed.length > 0 && window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.resolveStopoverRanges) {
      const resolved = window.JR_OPTIMIZER_ENGINE.resolveStopoverRanges(result, prevStopoverSeed, STATIONS);
      if (resolved && resolved.active && resolved.valid && Array.isArray(resolved.ranges) && resolved.ranges.length > 0) {
        ROUTE_STATE.stopoverRanges = resolved.ranges;
      }
    }

    // 重複区間あり時の案内バー制御
    if (overlapGuide) {
      overlapGuide.style.display = (!result.isOneWayTrip) ? 'flex' : 'none';
    }

    // デフォルトでは自動分割パネルを表示せず、通し1枚＋「分割・区切り比較」ボタンを表示
    applyThroughRouteResult(result);

    const pendingSplitIndices = Array.isArray(ROUTE_STATE.pendingSplitIndices) ? ROUTE_STATE.pendingSplitIndices.slice() : null;
    ROUTE_STATE.pendingSplitIndices = null;

    if (ROUTE_STATE.stopoverRanges.length > 0) {
      recomputeWithStopoverConstraint(result);
    } else if (shouldAutoApplyOverlap && ROUTE_STATE.allowOverlapAcrossSplits) {
      applyAutoOverlapSplitFromRoute(result);
    } else if (pendingSplitIndices && pendingSplitIndices.length > 0 && window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations) {
      const mRes = window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations(result, pendingSplitIndices, {
        fareType: ROUTE_STATE.currentFareType || 'adult',
        adjustForCityZones: false,
        skipGeometry: false
      });
      if (mRes && mRes.success && Array.isArray(mRes.tickets) && mRes.tickets.length > 1) {
        const breaks = mRes.tickets.length - 1;
        const planSpec = {
          mode: 'manual',
          splitIndices: pendingSplitIndices,
          label: `${breaks}分割（${mRes.tickets.length}枚：${(mRes.splitStationNames || []).join('・')}）`,
          shortLabel: `${breaks}分割（${mRes.tickets.length}枚）`,
          totalFare: mRes.totalFare,
          throughFare: mRes.throughFare,
          diffFromThrough: mRes.diffFromThrough,
          tickets: mRes.tickets
        };
        ROUTE_STATE.appliedSplitPlan = planSpec;
        ROUTE_STATE.activeSplitTicketIdx = 0;
        ROUTE_STATE.splitModalManualIndices = pendingSplitIndices.slice();
        renderAppliedSplitPanel(planSpec);
        updateRouteSplitActionBar(result);
        selectAppliedSplitTicket(0);
        updateMultiCopyButtonVisibility();
        updateFavoriteSaveButtonsUI();
      }
    }

    // URLクエリ同期 & 探索履歴保存
    syncRouteToUrl({
      ...result,
      options: {
        mode: engineSearchMode,
        useShinkansen: ROUTE_STATE.useShinkansen,
        shinkansenSegments: shSegs
      }
    });
    saveRouteHistory(result);

    resultContainer.style.display = 'block';
    const activeTicketResult = ROUTE_STATE.lastResult || result;
    fitTicketRowWidth();
    fitTicketViaWidth(activeTicketResult.marsString || '(直通)');
    fitValidityWidth();
    fitStopoverWidth();

    // スマホ結果表示モード (ボトムシート Half 展開 & サマリーバー更新)
    const routePanel = document.getElementById('route-panel');
    if (routePanel) {
      if (window.innerWidth <= 768) {
        routePanel.classList.add('has-result');
        const summaryText = document.getElementById('route-summary-text');
        if (summaryText) {
          const viaNames = viaStIds.map(id => STATIONS[id] ? getStationUiName(STATIONS[id]) : '').filter(Boolean);
          let text = `${getStationUiName(deptSt)} → `;
          if (viaNames.length > 0) {
            text += `(${viaNames.join('・')}) → `;
          }
          text += getStationUiName(destSt);
          summaryText.textContent = text;
          summaryText.title = text;
        }
        restoreRouteSheetHalfNoFlicker();
      } else {
        routePanel.classList.remove('has-result', 'mobile-sheet-half', 'mobile-sheet-full', 'mobile-sheet-mini', 'is-editing');
        routePanel.style.transform = '';
        routePanel.style.transition = '';
      }
    }

    // 探索ルートに基づいて新幹線候補チップを更新
    updateShinkansenCandidateChips();

    // 結果表示後は入力が変更されるまで経路探索ボタンを非活性 (グレーアウト)
    setSearchButtonEnabled(false);
  }

  // --- 通過路線・接続駅リストの共通描画ヘルパー ---
  function renderRouteSectionsList(sections) {
    const sectionsList = document.getElementById('route-sections-list');
    if (!sectionsList) return;
    sectionsList.innerHTML = '';
    (sections || []).forEach((sec, secIdx) => {
      const item = document.createElement('div');
      const isDup = sec.isDuplicate;
      item.className = 'route-section-item' + (isDup ? ' is-duplicate' : '');
      item.title = 'クリックでこの区間を地図上で強調表示';

      item.innerHTML = `
        <div class="route-section-bar" style="background:${isDup ? '#dc2626' : escapeHtml(sec.lineColor || '#0284c7')};"></div>
        <div class="route-section-info">
          <div class="route-section-line-name">
            <span>${escapeHtml(sec.lineName)}</span>
            <span class="mars-pill ${isDup ? 'pill-duplicate' : ''}">${isDup ? '重複' : escapeHtml(sec.marsName)}</span>
          </div>
          <div class="route-section-stations">${escapeHtml(getStationUiName(sec.from || sec.deptName))} → ${escapeHtml(getStationUiName(sec.to || sec.destName))} (${sec.stationCount}駅)</div>
        </div>
        <div class="route-section-kilo" style="${isDup ? 'color:#dc2626;font-weight:800;' : ''}">${sec.km.toFixed(1)} km</div>
      `;

      makeKeyboardActivatable(item, () => {
        highlightRouteSection(secIdx);
      });
      sectionsList.appendChild(item);
    });
  }

  function getFareTypeLabel(fareType) {
    if (fareType === 'child') return '小児';
    if (fareType === 'student') return '学割';
    return '大人';
  }

  function formatValidDaysLabel(ticket) {
    const vDays = (ticket && ticket.validDays && ticket.validDays > 0)
      ? ticket.validDays
      : (ticket?.routeResult?.fareRules?.validityDays || 1);
    const isSuburban = !!(ticket?.routeResult?.fareRules?.isSuburbanOnly);
    return (vDays === 1 || isSuburban) ? '当日限り' : `${vDays}日間`;
  }

  function formatDiffText(diff) {
    if (diff < 0) return `-￥${Math.abs(diff).toLocaleString()}`;
    if (diff === 0) return '±￥0';
    return `+￥${diff.toLocaleString()}`;
  }

  function formatManualDiffLabel(diff) {
    if (diff < 0) return `通しより ${Math.abs(diff).toLocaleString()}円お得`;
    if (diff === 0) return '通しと同額';
    return `通しより ${diff.toLocaleString()}円高い`;
  }

  function isOverlapSplitEligible(baseResult) {
    if (ROUTE_STATE.searchMode !== 'route' || !baseResult || !baseResult.success) return false;
    if (!Array.isArray(baseResult.fullSegments) || baseResult.fullSegments.length < 2) return false;
    const hasVias = Array.isArray(baseResult.viaIds) && baseResult.viaIds.length > 0;
    const isRoundTrip = !!(baseResult.deptId && baseResult.destId && baseResult.deptId === baseResult.destId);
    const hasOverlap = baseResult.isOneWayTrip === false;
    return hasVias || isRoundTrip || hasOverlap;
  }

  function renderSplitOverlapOptionRow(baseResult, allRes = undefined) {
    const row = document.getElementById('split-overlap-option-row');
    const chk = document.getElementById('chk-allow-overlap-across-splits');
    const pill = document.getElementById('split-overlap-diff-pill');
    if (!row || !chk) return;

    const eligible = isOverlapSplitEligible(baseResult);
    if (!eligible) {
      row.style.display = 'none';
      chk.checked = false;
      if (pill) {
        pill.textContent = '';
        pill.classList.remove('is-cheaper');
        pill.style.display = 'none';
      }
      return;
    }

    row.style.display = 'flex';
    chk.checked = !!ROUTE_STATE.allowOverlapAcrossSplits;

    if (pill) {
      if (ROUTE_STATE.allowOverlapAcrossSplits && allRes && allRes.success && allRes.usesOverlapRoute) {
        const saveOneWay = Number(allRes.savingsVsOneWay || 0);
        pill.textContent = saveOneWay > 0
          ? `最短折り返し適用 · 一筆書きより -￥${saveOneWay.toLocaleString()}`
          : '最短折り返し適用';
        pill.classList.add('is-cheaper');
        pill.style.display = 'inline-flex';
      } else if (ROUTE_STATE.allowOverlapAcrossSplits && allRes && allRes.success && allRes.oneWayCheapestFare !== null) {
        pill.textContent = '一筆書きが最安/同額';
        pill.classList.remove('is-cheaper');
        pill.style.display = 'inline-flex';
      } else {
        pill.textContent = '';
        pill.classList.remove('is-cheaper');
        pill.style.display = 'none';
      }
    }
  }

  function isRouteEligibleForSplit(baseResult) {
    if (!baseResult || !baseResult.success) return { eligible: false, reason: '経路がありません。' };
    if (!Array.isArray(baseResult.fullSegments) || baseResult.fullSegments.length < 2) return { eligible: false, reason: '通過駅が1駅以下のため分割比較できません。' };
    if (baseResult.isOneWayTrip === false) {
      return { eligible: true, overlapBaseRoute: true, reason: '' };
    }
    if (!baseResult.fareRules || baseResult.fareRules.isAvailable === false) {
      if (baseResult.fareRules && baseResult.fareRules.isSuburbanOnly === true) {
        return { eligible: true, suburbanLoopOnly: true, reason: '' };
      }
      return { eligible: false, reason: '発売不可区間を含むため分割比較できません。' };
    }
    return { eligible: true, reason: '' };
  }

  function isRouteEligibleForSameFareArea(baseResult) {
    if (!baseResult || !baseResult.success) return false;
    if (baseResult.isOneWayTrip === false || baseResult.isLoopRoute) return false;
    if (!baseResult.fareRules || baseResult.fareRules.isAvailable === false) return false;
    return true;
  }

  function ensureSameFareAreaLayers() {
    if (!map || !map.getSource || !map.addSource || !map.addLayer) return false;
    if (!map.getSource('same-fare-area-edges-source')) {
      map.addSource('same-fare-area-edges-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      const beforeId = map.getLayer('route-pins-circle') ? 'route-pins-circle' : undefined;
      map.addLayer({
        id: 'same-fare-area-edges-forward',
        type: 'line',
        source: 'same-fare-area-edges-source',
        filter: ['==', ['get', 'side'], 'forward'],
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': '#10b981',
          'line-width': 4.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.95
        }
      }, beforeId);
      map.addLayer({
        id: 'same-fare-area-edges-backward',
        type: 'line',
        source: 'same-fare-area-edges-source',
        filter: ['==', ['get', 'side'], 'backward'],
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': '#0ea5e9',
          'line-width': 4.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.95
        }
      }, beforeId);
    }
    if (!map.getSource('same-fare-area-points-source')) {
      map.addSource('same-fare-area-points-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'same-fare-area-points-circle',
        type: 'circle',
        source: 'same-fare-area-points-source',
        paint: {
          'circle-radius': 6,
          'circle-color': '#ffffff',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': ['match', ['get', 'side'], 'forward', '#10b981', '#0ea5e9']
        }
      });
      map.addLayer({
        id: 'same-fare-area-points-label',
        type: 'symbol',
        source: 'same-fare-area-points-source',
        layout: {
          'text-field': ['get', 'label'],
          'text-font': ['Noto Sans Regular'],
          'text-size': 12,
          'text-offset': [0, -1.2],
          'text-anchor': 'bottom',
          'text-allow-overlap': true
        },
        paint: {
          'text-color': ['match', ['get', 'side'], 'forward', '#047857', '#0369a1'],
          'text-halo-color': '#ffffff',
          'text-halo-width': 2
        }
      });
    }
    return true;
  }

  function clearSameFareAreaMapLayers() {
    if (!map) return;
    const edgeSrc = map.getSource('same-fare-area-edges-source');
    if (edgeSrc) edgeSrc.setData({ type: 'FeatureCollection', features: [] });
    const ptSrc = map.getSource('same-fare-area-points-source');
    if (ptSrc) ptSrc.setData({ type: 'FeatureCollection', features: [] });
  }

  function resetSameFareAreaOverlay() {
    ROUTE_STATE.sameFareAreaVisible = false;
    ROUTE_STATE.sameFareAreaResult = null;
    clearSameFareAreaMapLayers();
    const btn = document.getElementById('btn-toggle-same-fare-area');
    if (btn) {
      btn.classList.remove('is-active');
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = '同額エリア表示';
    }
    const panel = document.getElementById('same-fare-area-panel');
    if (panel) {
      panel.innerHTML = '';
      panel.style.display = 'none';
    }
  }

  function renderSameFareAreaOnMap(areaRes, baseRes) {
    if (!areaRes || !areaRes.supported || !ensureSameFareAreaLayers()) return;
    const routeEngine = window.JR_ROUTE_ENGINE;
    const tracks = (typeof window !== 'undefined' && window.JR_TRACKS) ? window.JR_TRACKS : {};
    const edgeFeatures = [];
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    const expandBounds = (lng, lat) => {
      if (typeof lng !== 'number' || typeof lat !== 'number') return;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    };
    if (baseRes && Array.isArray(baseRes.geometryLatlngs)) {
      baseRes.geometryLatlngs.forEach(pt => expandBounds(pt[1], pt[0]));
    }
    const buildEdgeFeatures = (edges, side) => {
      (edges || []).forEach(e => {
        let coords = null;
        if (routeEngine && routeEngine.getSegmentCoords) {
          const raw = routeEngine.getSegmentCoords(tracks, STATIONS, e.lineId, e.from, e.to, LINES);
          if (Array.isArray(raw) && raw.length >= 2) {
            coords = raw.map(pt => (pt[0] > 90 ? [pt[0], pt[1]] : [pt[1], pt[0]]));
          }
        }
        if (!coords) {
          const s1 = STATIONS[e.from];
          const s2 = STATIONS[e.to];
          if (s1 && s2) coords = [[s1.lng, s1.lat], [s2.lng, s2.lat]];
        }
        if (coords && coords.length >= 2) {
          coords.forEach(c => expandBounds(c[0], c[1]));
          edgeFeatures.push({
            type: 'Feature',
            properties: { side },
            geometry: { type: 'LineString', coordinates: coords }
          });
        }
      });
    };
    buildEdgeFeatures(areaRes.forward && areaRes.forward.edges, 'forward');
    buildEdgeFeatures(areaRes.backward && areaRes.backward.edges, 'backward');

    const pointFeatures = [];
    const buildPointFeatures = (list, side, prefix) => {
      (list || []).forEach(item => {
        const st = STATIONS[item.stationId];
        if (!st || typeof st.lng !== 'number' || typeof st.lat !== 'number') return;
        expandBounds(st.lng, st.lat);
        pointFeatures.push({
          type: 'Feature',
          properties: {
            side,
            stationId: item.stationId,
            stationName: item.stationName,
            label: `${prefix}：${item.stationName}`
          },
          geometry: { type: 'Point', coordinates: [st.lng, st.lat] }
        });
      });
    };
    buildPointFeatures(areaRes.forward && areaRes.forward.frontierStations, 'forward', 'ここまで同額');
    buildPointFeatures(areaRes.backward && areaRes.backward.frontierStations, 'backward', 'ここから同額');

    map.getSource('same-fare-area-edges-source').setData({ type: 'FeatureCollection', features: edgeFeatures });
    map.getSource('same-fare-area-points-source').setData({ type: 'FeatureCollection', features: pointFeatures });

    if (minLng !== Infinity && (edgeFeatures.length > 0 || pointFeatures.length > 0) && map.fitBounds) {
      map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
        padding: getVisibleMapPadding(70),
        maxZoom: 13,
        duration: 600
      });
    }
  }

  function renderSameFareAreaPanel(areaRes) {
    const panel = document.getElementById('same-fare-area-panel');
    if (!panel) return;
    if (!areaRes || !areaRes.supported) {
      panel.innerHTML = '';
      panel.style.display = 'none';
      return;
    }

    const fareLabel = `¥${(areaRes.baseFare || 0).toLocaleString()}`;
    const buildRowHtml = (label, list, side) => {
      const safeList = Array.isArray(list) ? list : [];
      const dotClass = side === 'forward' ? 'is-forward' : 'is-backward';
      let content = '';
      if (safeList.length === 0) {
        content = '<span class="same-fare-area-empty">この駅が同額の端です</span>';
      } else {
        const maxShow = 6;
        const shown = safeList.slice(0, maxShow);
        const rest = safeList.length - shown.length;
        const chipClass = side === 'backward' ? 'same-fare-area-chip is-backward' : 'same-fare-area-chip';
        content = shown.map(item =>
          `<button type="button" class="${chipClass}" data-side="${side}" data-station-id="${escapeHtml(item.stationId)}">${escapeHtml(item.stationName)}</button>`
        ).join('');
        if (rest > 0) {
          content += `<span class="same-fare-area-more">ほか${rest}駅</span>`;
        }
      }
      return `
        <div class="same-fare-area-row">
          <div class="same-fare-area-row-label">
            <span class="same-fare-area-dot ${dotClass}"></span>
            <span>${escapeHtml(label)}（同額 ${escapeHtml(fareLabel)}）</span>
          </div>
          <div class="same-fare-area-chips">${content}</div>
        </div>
      `;
    };

    panel.innerHTML =
      buildRowHtml('着駅の先', areaRes.forward && areaRes.forward.frontierStations, 'forward') +
      buildRowHtml('発駅の手前', areaRes.backward && areaRes.backward.frontierStations, 'backward');
    panel.style.display = 'flex';

    panel.querySelectorAll('.same-fare-area-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const side = chip.getAttribute('data-side');
        const stId = chip.getAttribute('data-station-id');
        const st = STATIONS[stId];
        if (!st) return;
        const inputEl = document.getElementById(side === 'forward' ? 'route-dest-input' : 'route-dept-input');
        if (!inputEl) return;
        setStationInputValue(inputEl, st);
        executeRouteSearch();
      });
    });
  }

  function toggleSameFareAreaOverlay() {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!isRouteEligibleForSameFareArea(baseRes) || !window.JR_OPTIMIZER_ENGINE || !window.JR_OPTIMIZER_ENGINE.findSameFareReachableEndpoints) {
      resetSameFareAreaOverlay();
      return;
    }
    if (ROUTE_STATE.sameFareAreaVisible) {
      resetSameFareAreaOverlay();
      return;
    }

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const areaRes = window.JR_OPTIMIZER_ENGINE.findSameFareReachableEndpoints(baseRes, { fareType });
    if (!areaRes || !areaRes.supported) {
      resetSameFareAreaOverlay();
      return;
    }

    ROUTE_STATE.sameFareAreaVisible = true;
    ROUTE_STATE.sameFareAreaResult = areaRes;

    const btn = document.getElementById('btn-toggle-same-fare-area');
    if (btn) {
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      btn.textContent = '同額エリア非表示';
    }

    renderSameFareAreaPanel(areaRes);
    renderSameFareAreaOnMap(areaRes, baseRes);
  }

  function updateRouteSplitActionBar(baseResult) {
    const actionBar = document.getElementById('route-split-action-bar');
    const openBtn = document.getElementById('btn-open-split-modal');
    const sameFareBtn = document.getElementById('btn-toggle-same-fare-area');
    const statusWrap = document.getElementById('route-split-action-status-wrap');
    const statusEl = document.getElementById('route-split-action-status');
    const clearActionBtn = document.getElementById('btn-clear-stopover-action');
    if (!actionBar || !openBtn) return;

    if (ROUTE_STATE.searchMode !== 'route' || !baseResult || !baseResult.success) {
      actionBar.style.display = 'none';
      if (sameFareBtn) sameFareBtn.style.display = 'none';
      resetSameFareAreaOverlay();
      return;
    }

    actionBar.style.display = 'flex';
    const check = isRouteEligibleForSplit(baseResult);
    openBtn.disabled = !check.eligible;
    openBtn.title = check.eligible ? '自動分割一覧・途中駅区切りを比較' : check.reason;

    if (sameFareBtn) {
      const sameFareEligible = isRouteEligibleForSameFareArea(baseResult);
      sameFareBtn.style.display = sameFareEligible ? 'inline-flex' : 'none';
      if (!sameFareEligible && ROUTE_STATE.sameFareAreaVisible) {
        resetSameFareAreaOverlay();
      }
    }

    if (statusWrap && statusEl) {
      const hasStopover = Array.isArray(ROUTE_STATE.stopoverRanges) && ROUTE_STATE.stopoverRanges.length > 0;
      const rangeLabel = hasStopover ? formatStopoverRangesLabel(ROUTE_STATE.stopoverRanges) : '';
      const hasAppliedOverlap = !!(ROUTE_STATE.appliedSplitPlan && ROUTE_STATE.appliedSplitPlan.usesOverlapRoute);
      const overlapSuffix = hasAppliedOverlap ? '（最短折り返し適用）' : '';

      if (hasStopover && isStopoverBarEligible(baseResult)) {
        if (ROUTE_STATE.stopoverInfeasibleReason) {
          statusEl.textContent = `途中下車し放題不可: ${rangeLabel}（クリックで対策確認）`;
          statusEl.classList.add('is-error');
          statusEl.title = ROUTE_STATE.stopoverInfeasibleReason.message || '';
        } else if (ROUTE_STATE.appliedSplitPlan && ROUTE_STATE.appliedSplitPlan.hasStopoverConstraint) {
          statusEl.textContent = `途中下車し放題: ${rangeLabel}${overlapSuffix}`;
          statusEl.classList.remove('is-error');
          statusEl.title = ROUTE_STATE.appliedSplitPlan.label || '';
        } else {
          statusEl.textContent = `途中下車し放題: ${rangeLabel}`;
          statusEl.classList.remove('is-error');
          statusEl.title = '';
        }
        statusWrap.style.display = 'inline-flex';
        if (clearActionBtn) clearActionBtn.style.display = 'inline-flex';
      } else if (ROUTE_STATE.appliedSplitPlan && check.eligible) {
        statusEl.textContent = `適用中：${ROUTE_STATE.appliedSplitPlan.shortLabel}${overlapSuffix}`;
        statusEl.classList.remove('is-error');
        statusEl.title = '';
        statusWrap.style.display = 'inline-flex';
        if (clearActionBtn) clearActionBtn.style.display = 'none';
      } else {
        statusEl.textContent = '';
        statusEl.classList.remove('is-error');
        statusEl.title = '';
        statusWrap.style.display = 'none';
        if (clearActionBtn) clearActionBtn.style.display = 'none';
      }
    }
  }

  function applyThroughRouteResult(baseResult) {
    if (!baseResult) return;
    ROUTE_STATE.appliedSplitPlan = null;
    ROUTE_STATE.activeSplitIdx = -1;
    ROUTE_STATE.activeSplitTicketIdx = 0;

    const splitPanel = document.getElementById('route-split-panel');
    const ticketsListEl = document.getElementById('route-split-tickets-list');
    if (splitPanel) splitPanel.style.display = 'none';
    if (ticketsListEl) {
      ticketsListEl.innerHTML = '';
      ticketsListEl.style.display = 'none';
    }

    ROUTE_STATE.lastResult = baseResult;
    renderMarsTicket(baseResult);
    renderRouteSectionsList(baseResult.sections || []);
    fitTicketRowWidth();
    fitTicketViaWidth(baseResult.marsString || '(直通)');
    fitValidityWidth();
    fitStopoverWidth();
    drawRouteOnMap(baseResult);
    updateRouteSplitActionBar(baseResult);
    updateMultiCopyButtonVisibility();
    updateFavoriteSaveButtonsUI();
  }

  function resetAppliedSplitToThrough() {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (baseRes) {
      applyThroughRouteResult(baseRes);
      syncRouteToUrl({
        ...baseRes,
        options: {
          mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
          useShinkansen: ROUTE_STATE.useShinkansen,
          shinkansenSegments: ROUTE_STATE.shinkansenSegments
        }
      });
    }
  }

  function formatStopoverRangesLabel(ranges) {
    if (!Array.isArray(ranges) || ranges.length === 0) return '';
    return ranges.map(r => `${r.fromName || r.fromId}〜${r.toName || r.toId}`).join('・');
  }

  function isStopoverBarEligible(baseResult) {
    return ROUTE_STATE.searchMode === 'route' &&
      !!(baseResult && baseResult.success &&
         Array.isArray(baseResult.fullSegments) && baseResult.fullSegments.length >= 2 &&
         (baseResult.isOneWayTrip !== false || isOverlapSplitEligible(baseResult)));
  }

  function populateStopoverRangeSelects(baseResult) {
    const fromSel = document.getElementById('stopover-range-from');
    const toSel = document.getElementById('stopover-range-to');
    if (!fromSel || !toSel || !baseResult || !Array.isArray(baseResult.fullSegments)) return;

    const segs = baseResult.fullSegments;
    const N = segs.length;
    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const viaSet = new Set(Array.isArray(baseResult.viaIds) ? baseResult.viaIds : []);

    let cumTenths = 0;
    const optionsHtml = [];
    for (let idx = 0; idx <= N; idx++) {
      if (idx > 0) {
        const prevSeg = segs[idx - 1];
        cumTenths += Math.round((prevSeg.dist !== undefined ? prevSeg.dist : (prevSeg.km || 0)) * 10);
      }
      const stId = nodeIds[idx];
      const st = (typeof STATIONS !== 'undefined' && STATIONS[stId]) ? STATIONS[stId] : null;
      const stName = st ? getStationUiName(st) : stId;
      const isTransfer = idx > 0 && idx < N && segs[idx - 1].lineId !== segs[idx].lineId;
      const tags = [];
      if (idx === 0) tags.push('発');
      else if (idx === N) tags.push('着');
      else if (viaSet.has(stId)) tags.push('経由');
      else if (isTransfer) tags.push('乗換');
      const tagStr = tags.length > 0 ? `[${tags.join('/')}] ` : '';
      optionsHtml.push(`<option value="${idx}" data-station-id="${escapeHtml(stId)}">${escapeHtml(tagStr + stName)} (${(cumTenths / 10).toFixed(1)}km)</option>`);
    }

    const html = optionsHtml.join('');
    fromSel.innerHTML = html;
    toSel.innerHTML = html;

    const activeRange = (ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0)
      ? ROUTE_STATE.stopoverRanges[0]
      : null;

    if (activeRange) {
      fromSel.value = String(activeRange.startIdx);
      toSel.value = String(activeRange.endIdx);
    } else {
      const viaIndices = [];
      for (let idx = 1; idx < N; idx++) {
        if (viaSet.has(nodeIds[idx])) viaIndices.push(idx);
      }
      const defStart = viaIndices.length >= 2 ? viaIndices[0] : (viaIndices.length === 1 ? 0 : 0);
      const defEnd = viaIndices.length >= 2 ? viaIndices[viaIndices.length - 1] : (viaIndices.length === 1 ? viaIndices[0] : N);
      fromSel.value = String(defStart);
      toSel.value = String(defEnd);
    }

    const applyBtn = document.getElementById('btn-apply-stopover-range');
    if (applyBtn) {
      applyBtn.disabled = (fromSel.value === toSel.value);
    }
  }

  function renderStopoverRangeFeedback(feedback) {
    const fbEl = document.getElementById('stopover-range-feedback');
    if (!fbEl) return;
    if (!feedback || !feedback.message) {
      fbEl.innerHTML = '';
      fbEl.className = 'stopover-range-feedback';
      fbEl.style.display = 'none';
      return;
    }

    fbEl.className = 'stopover-range-feedback ' +
      (feedback.type === 'error' ? 'is-error' : (feedback.type === 'warn' ? 'is-warn' : 'is-success'));
    let html = `<div>${escapeHtml(feedback.message)}</div>`;

    if (Array.isArray(feedback.bypassSuggestions) && feedback.bypassSuggestions.length > 0) {
      html += '<div class="stopover-bypass-actions">';
      feedback.bypassSuggestions.forEach((s, idx) => {
        const label = `${s.pair ? s.pair.name : '新幹線'}組込・再検索` + (Number.isFinite(s.cheapestValidFare) ? `（￥${s.cheapestValidFare.toLocaleString()}）` : '');
        html += `<button type="button" class="btn-stopover-shinkansen-bypass" data-bypass-idx="${idx}">${escapeHtml(label)}</button>`;
      });
      html += '</div>';
    }

    fbEl.innerHTML = html;
    fbEl.style.display = 'flex';

    if (Array.isArray(feedback.bypassSuggestions) && feedback.bypassSuggestions.length > 0) {
      fbEl.querySelectorAll('.btn-stopover-shinkansen-bypass').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.getAttribute('data-bypass-idx'), 10);
          const sugg = feedback.bypassSuggestions[idx];
          if (sugg) applyShinkansenBypassSuggestion(sugg);
        });
      });
    }
  }

  function renderStopoverRangeBar(baseResult, feedback = undefined) {
    const bar = document.getElementById('stopover-range-bar');
    const pill = document.getElementById('stopover-range-pill');
    const clearBtn = document.getElementById('btn-clear-stopover-range');
    if (!bar) return;

    if (!isStopoverBarEligible(baseResult)) {
      bar.style.display = 'none';
      renderStopoverRangeFeedback(null);
      return;
    }

    bar.style.display = 'flex';
    const hasActive = Array.isArray(ROUTE_STATE.stopoverRanges) && ROUTE_STATE.stopoverRanges.length > 0;
    bar.classList.toggle('is-active', hasActive);

    populateStopoverRangeSelects(baseResult);

    if (pill) {
      if (hasActive) {
        pill.textContent = formatStopoverRangesLabel(ROUTE_STATE.stopoverRanges);
        pill.style.display = 'inline-flex';
      } else {
        pill.textContent = '';
        pill.style.display = 'none';
      }
    }

    if (clearBtn) clearBtn.disabled = !hasActive;

    if (feedback !== undefined) {
      ROUTE_STATE.stopoverLastFeedback = feedback;
      renderStopoverRangeFeedback(feedback);
    } else if (ROUTE_STATE.stopoverLastFeedback) {
      renderStopoverRangeFeedback(ROUTE_STATE.stopoverLastFeedback);
    } else {
      renderStopoverRangeFeedback(null);
    }
  }

  function applyShinkansenBypassSuggestion(suggestion) {
    if (!suggestion) return;
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    const savedRanges = (ROUTE_STATE.stopoverRanges || []).map(r => ({ fromId: r.fromId, toId: r.toId }));
    ROUTE_STATE.pendingStopoverRanges = savedRanges.length > 0 ? savedRanges : null;

    if (Array.isArray(suggestion.viaIds) && typeof addViaStationRow === 'function') {
      const viaContainer = document.getElementById('route-via-container');
      if (viaContainer) viaContainer.innerHTML = '';
      suggestion.viaIds.forEach(vId => {
        const vSt = (typeof STATIONS !== 'undefined' && STATIONS[vId]) ? STATIONS[vId] : null;
        if (vSt) addViaStationRow(vSt);
      });
      if (typeof updateViaStationNumbers === 'function') updateViaStationNumbers();
    }

    if (Array.isArray(suggestion.shinkansenSegments)) {
      ROUTE_STATE.shinkansenSegments = [];
      suggestion.shinkansenSegments.forEach(seg => {
        if (seg.fromId && seg.toId && typeof STATIONS !== 'undefined' && STATIONS[seg.fromId] && STATIONS[seg.toId]) {
          addShinkansenSegment(STATIONS[seg.fromId], STATIONS[seg.toId]);
        }
      });
      if (typeof renderShinkansenSegmentsList === 'function') renderShinkansenSegmentsList();
    }

    ROUTE_STATE.useShinkansen = true;
    const shChk = document.getElementById('chk-use-shinkansen');
    if (shChk) shChk.checked = true;

    executeRouteSearch();
  }

  function buildStopoverConstraintFeedbackText(planFare, throughFare, unconstrainedFare) {
    const parts = [`制約適用中：￥${planFare.toLocaleString()}`];
    if (Number.isFinite(throughFare) && throughFare > 0) {
      parts.push(`通し ￥${throughFare.toLocaleString()} より ${formatDiffText(planFare - throughFare)}`);
    }
    if (Number.isFinite(unconstrainedFare) && unconstrainedFare > 0) {
      const diffU = planFare - unconstrainedFare;
      parts.push(diffU === 0
        ? `制約なし最安 ￥${unconstrainedFare.toLocaleString()} と同額`
        : `制約なし最安 ￥${unconstrainedFare.toLocaleString()} より ${formatDiffText(diffU)}`);
    }
    return `${parts[0]}（${parts.slice(1).join(' / ')}）`;
  }

  function recomputeWithStopoverConstraint(baseRes) {
    if (!baseRes || !window.JR_OPTIMIZER_ENGINE) return;
    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const allowOverlap = !!ROUTE_STATE.allowOverlapAcrossSplits;
    const ranges = ROUTE_STATE.stopoverRanges || [];
    if (ranges.length === 0) {
      resetAppliedSplitToThrough();
      renderStopoverRangeBar(baseRes, null);
      return;
    }

    let allRes = null;
    let unconstrainedRes = null;
    try {
      allRes = window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns(baseRes, {
        fareType,
        maxSplits: 8,
        maxPatternsPerSplit: 20,
        stopoverRanges: ranges,
        allowOverlapAcrossSplits: allowOverlap,
        skipGeometry: false
      });
      if (allRes) {
        allRes._allowOverlapUsed = allowOverlap;
      }
      if (allowOverlap || (baseRes.fareRules && baseRes.fareRules.isAvailable !== false)) {
        unconstrainedRes = window.JR_OPTIMIZER_ENGINE.findOptimalSplitTickets(baseRes, {
          fareType,
          allowOverlapAcrossSplits: allowOverlap,
          skipGeometry: true
        });
      }
    } catch (err) {
      console.warn('Stopover constraint optimization failed:', err);
    }

    const unconstrainedFare = (unconstrainedRes && Number.isFinite(unconstrainedRes.cheapestSplitFare))
      ? unconstrainedRes.cheapestSplitFare
      : null;
    ROUTE_STATE.allSplitsResult = allRes;
    ROUTE_STATE.unconstrainedSplitFare = unconstrainedFare;
    if (allRes && Array.isArray(allRes.levels) && allRes.levels.length > 0) {
      ROUTE_STATE.splitModalSelectedLevelIdx = allRes.levels.length - 1;
      ROUTE_STATE.splitModalSelectedPatternIdx = 0;
    }

    if (!allRes || !allRes.hasValidSolution || !Array.isArray(allRes.levels) || allRes.levels.length === 0) {
      const reason = allRes && allRes.infeasibleReason;
      ROUTE_STATE.stopoverInfeasibleReason = reason || {
        message: '指定した途中下車し放題区間を満たす分割案を構成できませんでした。',
        shinkansenBypassSuggestions: []
      };
      applyThroughRouteResult(baseRes);
      const fb = {
        type: 'error',
        message: ROUTE_STATE.stopoverInfeasibleReason.message,
        bypassSuggestions: ROUTE_STATE.stopoverInfeasibleReason.shinkansenBypassSuggestions || []
      };
      renderStopoverRangeBar(baseRes, fb);
      if (!ROUTE_STATE.splitModalOpen) {
        ROUTE_STATE.splitModalTab = 'auto';
        openSplitCompareModal();
      } else {
        renderSplitModalAutoTab();
      }
      return;
    }

    ROUTE_STATE.stopoverInfeasibleReason = null;
    const bestLevel = allRes.levels[allRes.levels.length - 1];
    const bestPat = (bestLevel.patterns && bestLevel.patterns[0]) || null;
    if (!bestPat) return;

    const rangeLabel = formatStopoverRangesLabel(ranges);
    const planLabel = bestLevel.splitCount <= 1
      ? `途中下車し放題（通し1枚・${rangeLabel}対応）`
      : `${bestLevel.splitBreaks}分割（${bestLevel.splitCount}枚：${bestPat.splitStationNames.join('・')}）`;

    const fbMsg = buildStopoverConstraintFeedbackText(bestPat.totalFare, allRes.throughFare, unconstrainedFare);
    ROUTE_STATE.stopoverLastFeedback = {
      type: allRes.throughSatisfiesStopover === false ? 'warn' : 'success',
      message: allRes.throughSatisfiesStopover === false
        ? `${fbMsg} · 通し1枚はゾーン制約等で不可のため分割案のみ表示`
        : fbMsg
    };

    applySplitPlanToMainView({
      mode: 'auto',
      hasStopoverConstraint: true,
      usesOverlapRoute: !!bestPat.usesOverlapRoute,
      overlapRouteResult: bestPat.route || allRes.overlapRouteResult || null,
      savingsVsOneWay: Number(allRes.savingsVsOneWay || 0),
      stopoverRanges: ranges.slice(),
      unconstrainedCheapestFare: unconstrainedFare,
      label: planLabel,
      shortLabel: bestLevel.splitCount <= 1
        ? `途中下車し放題(${rangeLabel})`
        : `${bestLevel.splitBreaks}分割・${rangeLabel}`,
      boundaries: bestPat.boundaries.slice(),
      totalFare: bestPat.totalFare,
      throughFare: allRes.throughFare,
      diffFromThrough: bestPat.diffFromThrough,
      tickets: bestPat.tickets
    });

    renderStopoverRangeBar(baseRes, ROUTE_STATE.stopoverLastFeedback);
  }

  function applyAutoOverlapSplitFromRoute(baseRes) {
    if (!baseRes || !window.JR_OPTIMIZER_ENGINE || !window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns) return;
    const fareType = ROUTE_STATE.currentFareType || 'adult';
    let allRes = null;
    try {
      allRes = window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns(baseRes, {
        fareType,
        maxSplits: 8,
        maxPatternsPerSplit: 20,
        allowOverlapAcrossSplits: true,
        skipGeometry: false
      });
      if (allRes) {
        allRes._allowOverlapUsed = true;
      }
    } catch (err) {
      console.warn('Auto overlap split calculation failed:', err);
    }
    ROUTE_STATE.allSplitsResult = allRes;
    if (!allRes || !allRes.success || !Array.isArray(allRes.levels) || allRes.levels.length === 0) return;

    const bestLevel = allRes.levels[allRes.levels.length - 1];
    const bestPat = (bestLevel && bestLevel.patterns && bestLevel.patterns[0]) || null;
    if (!bestPat || bestLevel.splitCount <= 1) return;

    ROUTE_STATE.splitModalSelectedLevelIdx = allRes.levels.length - 1;
    ROUTE_STATE.splitModalSelectedPatternIdx = 0;

    applySplitPlanToMainView({
      mode: 'auto',
      hasStopoverConstraint: false,
      usesOverlapRoute: !!bestPat.usesOverlapRoute,
      overlapRouteResult: bestPat.route || allRes.overlapRouteResult || null,
      savingsVsOneWay: Number(allRes.savingsVsOneWay || 0),
      stopoverRanges: [],
      unconstrainedCheapestFare: null,
      label: `${bestLevel.splitBreaks}分割（${bestLevel.splitCount}枚：${bestPat.splitStationNames.join('・')}）`,
      shortLabel: `${bestLevel.splitBreaks}分割（${bestLevel.splitCount}枚）`,
      boundaries: bestPat.boundaries.slice(),
      totalFare: bestPat.totalFare,
      throughFare: allRes.throughFare,
      diffFromThrough: bestPat.diffFromThrough,
      tickets: bestPat.tickets
    });
  }

  function clearStopoverRangeConstraint(options = {}) {
    const stayInModal = !!options.stayInModal;
    ROUTE_STATE.stopoverRanges = [];
    ROUTE_STATE.pendingStopoverRanges = null;
    ROUTE_STATE.stopoverInfeasibleReason = null;
    ROUTE_STATE.stopoverLastFeedback = null;
    ROUTE_STATE.unconstrainedSplitFare = null;
    ROUTE_STATE.allSplitsResult = null;
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (baseRes) {
      if (!stayInModal || (ROUTE_STATE.appliedSplitPlan && ROUTE_STATE.appliedSplitPlan.hasStopoverConstraint)) {
        applyThroughRouteResult(baseRes);
      } else {
        updateRouteSplitActionBar(baseRes);
      }
      renderStopoverRangeBar(baseRes, null);
      syncRouteToUrl({
        ...baseRes,
        options: {
          mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
          useShinkansen: ROUTE_STATE.useShinkansen,
          shinkansenSegments: ROUTE_STATE.shinkansenSegments
        }
      });
    }
    if (stayInModal && ROUTE_STATE.splitModalOpen) {
      renderSplitModalAutoTab();
    }
  }

  function renderAppliedSplitPanel(planSpec) {
    const splitPanel = document.getElementById('route-split-panel');
    const summaryTextEl = document.getElementById('route-split-summary-text');
    const stopoverDiffEl = document.getElementById('route-split-stopover-diff');
    const ticketsListEl = document.getElementById('route-split-tickets-list');
    if (!splitPanel || !ticketsListEl || !planSpec) return;

    if (summaryTextEl) {
      const hasThrough = Number.isFinite(planSpec.throughFare) && planSpec.throughFare > 0;
      const diffStr = hasThrough ? formatDiffText(planSpec.diffFromThrough) : '最短折り返し分割';
      const overlapTag = planSpec.usesOverlapRoute ? ' [最短折り返し適用]' : '';
      summaryTextEl.textContent = `${planSpec.label}${overlapTag}（合計 ￥${planSpec.totalFare.toLocaleString()} / ${diffStr}）`;
    }

    if (stopoverDiffEl) {
      if (planSpec.hasStopoverConstraint) {
        stopoverDiffEl.textContent = buildStopoverConstraintFeedbackText(
          planSpec.totalFare,
          planSpec.throughFare,
          planSpec.unconstrainedCheapestFare
        );
        stopoverDiffEl.style.display = 'block';
      } else {
        stopoverDiffEl.textContent = '';
        stopoverDiffEl.style.display = 'none';
      }
    }

    ticketsListEl.innerHTML = '';
    ticketsListEl.style.display = 'flex';
    const activeIdx = ROUTE_STATE.activeSplitTicketIdx || 0;

    planSpec.tickets.forEach((t, tIdx) => {
      const card = document.createElement('div');
      card.className = 'cheapest-ticket-card route-split-ticket-card' + (tIdx === activeIdx ? ' active' : '');
      card.setAttribute('data-split-ticket-idx', String(tIdx));

      const ticketColor = CHEAPEST_TICKET_COLORS[tIdx % CHEAPEST_TICKET_COLORS.length];
      card.style.borderLeft = `4px solid ${ticketColor}`;

      const validText = formatValidDaysLabel(t);
      const coveredLabel = (t.coversStopoverRange && Array.isArray(t.coveredStopoverRanges) && t.coveredStopoverRanges.length > 0)
        ? formatStopoverRangesLabel(t.coveredStopoverRanges)
        : formatStopoverRangesLabel(planSpec.stopoverRanges);
      const stopoverUnlimitedBadge = t.coversStopoverRange
        ? `<span class="cheapest-ticket-badge badge-stopover-unlimited">途中下車し放題（${escapeHtml(coveredLabel)}対応）</span>`
        : '';
      const stopoverBadge = t.stopoverAllowed
        ? '<span class="cheapest-ticket-badge badge-stopover">途中下車可</span>'
        : '';
      const kmMetaPrefix = t.coversStopoverRange ? 'まとめ営業キロ: ' : '';

      card.innerHTML = `
        <div class="cheapest-ticket-card-header">
          <div class="cheapest-ticket-title-row">
            <span class="cheapest-ticket-num" style="background:${ticketColor};">${tIdx + 1}</span>
            <span class="cheapest-ticket-stations">${escapeHtml(t.deptName || '')} → ${escapeHtml(t.destName || '')}</span>
            ${stopoverUnlimitedBadge}
            ${stopoverBadge}
          </div>
          <div class="cheapest-ticket-fare">￥${(t.fare || 0).toLocaleString()}</div>
        </div>
        <div class="cheapest-ticket-meta">
          <span>${kmMetaPrefix}${t.totalKm ? t.totalKm.toFixed(1) : 0} km · ${validText}${t.coversStopoverRange ? ' · 指定区間全駅途中下車可' : ''}</span>
          ${t.routeResult && t.routeResult.marsString ? `<span><em>${escapeHtml(t.routeResult.marsString)}</em></span>` : ''}
        </div>
      `;

      makeKeyboardActivatable(card, () => {
        selectAppliedSplitTicket(tIdx);
      });
      ticketsListEl.appendChild(card);
    });

    splitPanel.style.display = 'flex';
  }

  function selectAppliedSplitTicket(ticketIdx) {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    const planSpec = ROUTE_STATE.appliedSplitPlan;
    if (!planSpec || !Array.isArray(planSpec.tickets) || planSpec.tickets.length === 0) return;
    if (ticketIdx < 0 || ticketIdx >= planSpec.tickets.length) ticketIdx = 0;

    ROUTE_STATE.activeSplitTicketIdx = ticketIdx;

    document.querySelectorAll('#route-split-tickets-list .route-split-ticket-card').forEach((c, idx) => {
      c.classList.toggle('active', idx === ticketIdx);
    });

    const ticket = planSpec.tickets[ticketIdx];
    if (!ticket || !ticket.routeResult) return;

    ROUTE_STATE.lastResult = ticket.routeResult;
    renderMarsTicket(ticket.routeResult);
    renderRouteSectionsList(ticket.routeResult.sections || []);
    fitTicketRowWidth();
    fitTicketViaWidth(ticket.routeResult.marsString || '(直通)');
    fitValidityWidth();
    fitStopoverWidth();

    drawMultiTicketOnMap(planSpec, ticketIdx, {
      deptId: baseRes ? baseRes.deptId : planSpec.tickets[0].deptId,
      destId: baseRes ? baseRes.destId : planSpec.tickets[planSpec.tickets.length - 1].destId,
      visitIds: (baseRes && Array.isArray(baseRes.viaIds)) ? baseRes.viaIds : []
    });
  }

  function applySplitPlanToMainView(planSpec) {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    const allowSingleConstrained = !!(planSpec && planSpec.hasStopoverConstraint && Array.isArray(planSpec.tickets) && planSpec.tickets.length === 1);
    if (!planSpec || !Array.isArray(planSpec.tickets) || (planSpec.tickets.length <= 1 && !allowSingleConstrained)) {
      resetAppliedSplitToThrough();
      closeSplitCompareModal();
      return;
    }

    ROUTE_STATE.appliedSplitPlan = planSpec;
    ROUTE_STATE.activeSplitTicketIdx = 0;

    renderAppliedSplitPanel(planSpec);
    updateRouteSplitActionBar(baseRes);
    selectAppliedSplitTicket(0);
    updateMultiCopyButtonVisibility();
    updateFavoriteSaveButtonsUI();
    if (baseRes) {
      syncRouteToUrl({
        ...baseRes,
        options: {
          mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
          useShinkansen: ROUTE_STATE.useShinkansen,
          shinkansenSegments: ROUTE_STATE.shinkansenSegments
        }
      });
    }
    closeSplitCompareModal();
  }

  function recalcAppliedSplitForFareType(baseRes) {
    const plan = ROUTE_STATE.appliedSplitPlan;
    if (!plan || !baseRes || !window.JR_OPTIMIZER_ENGINE) return;

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const sliceBase = (plan.usesOverlapRoute && plan.overlapRouteResult) ? plan.overlapRouteResult : baseRes;
    const throughFare = (baseRes.isOneWayTrip !== false && baseRes.fareRules && baseRes.fareRules.isAvailable !== false)
      ? window.JR_OPTIMIZER_ENGINE.getTicketPrice(baseRes.fareRules, fareType)
      : 0;

    if (plan.mode === 'manual' && Array.isArray(plan.splitIndices) && plan.splitIndices.length > 0 && window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations) {
      const mRes = window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations(baseRes, plan.splitIndices, {
        fareType,
        skipGeometry: false
      });
      if (!mRes || !mRes.success) {
        resetAppliedSplitToThrough();
        return;
      }
      ROUTE_STATE.appliedSplitPlan = {
        ...plan,
        totalFare: mRes.totalFare,
        throughFare: mRes.throughFare,
        diffFromThrough: mRes.diffFromThrough,
        tickets: mRes.tickets
      };
    } else if (plan.hasStopoverConstraint && window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns) {
      recomputeWithStopoverConstraint(baseRes);
      return;
    } else if (Array.isArray(plan.boundaries) && window.JR_OPTIMIZER_ENGINE.buildExactSubTicket) {
      const newTickets = [];
      let sumFare = 0;
      for (let m = 0; m < plan.boundaries.length - 1; m++) {
        const subT = window.JR_OPTIMIZER_ENGINE.buildExactSubTicket(sliceBase, plan.boundaries[m], plan.boundaries[m + 1], {
          fareType,
          buildGeometry: true
        });
        if (!subT || !Number.isFinite(subT.fare)) {
          resetAppliedSplitToThrough();
          return;
        }
        sumFare += subT.fare;
        newTickets.push({ ...subT, stopoverStations: [], stopoverTargetIds: [] });
      }
      ROUTE_STATE.appliedSplitPlan = {
        ...plan,
        totalFare: sumFare,
        throughFare,
        diffFromThrough: throughFare > 0 ? (sumFare - throughFare) : 0,
        tickets: newTickets
      };
    }

    renderAppliedSplitPanel(ROUTE_STATE.appliedSplitPlan);
    updateRouteSplitActionBar(baseRes);
    selectAppliedSplitTicket(ROUTE_STATE.activeSplitTicketIdx);
    updateMultiCopyButtonVisibility();
    updateFavoriteSaveButtonsUI();
  }

  function setupSplitCompareModalEvents() {
    const openBtn = document.getElementById('btn-open-split-modal');
    if (openBtn) {
      openBtn.addEventListener('click', () => {
        openSplitCompareModal();
      });
    }

    const resetBtn = document.getElementById('btn-reset-to-through');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0) {
          clearStopoverRangeConstraint();
        } else {
          resetAppliedSplitToThrough();
        }
      });
    }

    const actionStatusEl = document.getElementById('route-split-action-status');
    if (actionStatusEl) {
      actionStatusEl.addEventListener('click', () => {
        if (actionStatusEl.classList.contains('is-error')) {
          ROUTE_STATE.splitModalTab = 'auto';
          openSplitCompareModal();
        }
      });
    }

    const clearActionBtn = document.getElementById('btn-clear-stopover-action');
    if (clearActionBtn) {
      clearActionBtn.addEventListener('click', () => {
        clearStopoverRangeConstraint();
      });
    }

    const fromSel = document.getElementById('stopover-range-from');
    const toSel = document.getElementById('stopover-range-to');
    const applyStopoverBtn = document.getElementById('btn-apply-stopover-range');
    const syncApplyDisabled = () => {
      if (applyStopoverBtn && fromSel && toSel) {
        applyStopoverBtn.disabled = (fromSel.value === toSel.value);
      }
    };
    if (fromSel) fromSel.addEventListener('change', syncApplyDisabled);
    if (toSel) toSel.addEventListener('change', syncApplyDisabled);

    if (applyStopoverBtn) {
      applyStopoverBtn.addEventListener('click', () => {
        const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
        if (!baseRes || !fromSel || !toSel) return;
        const idx1 = parseInt(fromSel.value, 10);
        const idx2 = parseInt(toSel.value, 10);
        if (!Number.isInteger(idx1) || !Number.isInteger(idx2) || idx1 === idx2) return;
        const startIdx = Math.min(idx1, idx2);
        const endIdx = Math.max(idx1, idx2);
        const segs = baseRes.fullSegments || [];
        const nodeIds = segs.length > 0 ? [segs[0].from, ...segs.map(s => s.to)] : [];
        const fromId = nodeIds[startIdx];
        const toId = nodeIds[endIdx];
        const fromName = (typeof STATIONS !== 'undefined' && STATIONS[fromId] && STATIONS[fromId].name) || fromId;
        const toName = (typeof STATIONS !== 'undefined' && STATIONS[toId] && STATIONS[toId].name) || toId;
        ROUTE_STATE.stopoverRanges = [{ startIdx, endIdx, fromId, toId, fromName, toName }];
        ROUTE_STATE.allSplitsResult = null;
        ROUTE_STATE.stopoverInfeasibleReason = null;
        ROUTE_STATE.stopoverLastFeedback = null;
        renderStopoverRangeBar(baseRes, null);
        updateRouteSplitActionBar(baseRes);
        syncRouteToUrl({
          ...baseRes,
          options: {
            mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
            useShinkansen: ROUTE_STATE.useShinkansen,
            shinkansenSegments: ROUTE_STATE.shinkansenSegments
          }
        });
        renderSplitModalAutoTab();
      });
    }

    const clearStopoverBtn = document.getElementById('btn-clear-stopover-range');
    if (clearStopoverBtn) {
      clearStopoverBtn.addEventListener('click', () => {
        clearStopoverRangeConstraint({ stayInModal: true });
      });
    }

    const allowOverlapChk = document.getElementById('chk-allow-overlap-across-splits');
    if (allowOverlapChk) {
      allowOverlapChk.addEventListener('change', () => {
        ROUTE_STATE.allowOverlapAcrossSplits = !!allowOverlapChk.checked;
        ROUTE_STATE.allSplitsResult = null;
        const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
        if (baseRes) {
          syncRouteToUrl({
            ...baseRes,
            options: {
              mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
              useShinkansen: ROUTE_STATE.useShinkansen,
              shinkansenSegments: ROUTE_STATE.shinkansenSegments
            }
          });
        }
        renderSplitModalAutoTab();
      });
    }

    const closeBtn = document.getElementById('btn-close-split-modal');
    const backdrop = document.getElementById('split-modal-backdrop');
    if (closeBtn) closeBtn.addEventListener('click', closeSplitCompareModal);
    if (backdrop) backdrop.addEventListener('click', closeSplitCompareModal);

    document.querySelectorAll('.split-modal-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab') || 'auto';
        switchSplitModalTab(tab);
      });
    });

    const filterInput = document.getElementById('split-manual-filter');
    const filterClearBtn = document.getElementById('btn-split-manual-filter-clear');
    const junctionToggle = document.getElementById('chk-split-manual-junctions-only');
    if (filterInput) {
      filterInput.addEventListener('input', () => {
        if (filterClearBtn) {
          filterClearBtn.style.display = filterInput.value.trim() ? 'block' : 'none';
        }
        renderSplitModalManualStationList();
      });
    }
    if (filterClearBtn && filterInput) {
      filterClearBtn.addEventListener('click', () => {
        filterInput.value = '';
        filterClearBtn.style.display = 'none';
        renderSplitModalManualStationList();
        filterInput.focus();
      });
    }
    if (junctionToggle) {
      junctionToggle.addEventListener('change', () => {
        renderSplitModalManualStationList();
      });
    }

    const applyAutoBtn = document.getElementById('btn-apply-auto-split');
    if (applyAutoBtn) {
      applyAutoBtn.addEventListener('click', () => {
        const allRes = ROUTE_STATE.allSplitsResult;
        if (!allRes || !Array.isArray(allRes.levels)) return;
        const lvl = allRes.levels[ROUTE_STATE.splitModalSelectedLevelIdx];
        if (!lvl || !Array.isArray(lvl.patterns)) return;
        const pat = lvl.patterns[ROUTE_STATE.splitModalSelectedPatternIdx] || lvl.patterns[0];
        if (!pat) return;

        const hasConstraint = !!(allRes.hasStopoverConstraint && ROUTE_STATE.stopoverRanges && ROUTE_STATE.stopoverRanges.length > 0);
        const rangeLabel = hasConstraint ? formatStopoverRangesLabel(ROUTE_STATE.stopoverRanges) : '';

        if (lvl.splitCount <= 1 && !hasConstraint) {
          applySplitPlanToMainView(null);
          return;
        }
        applySplitPlanToMainView({
          mode: 'auto',
          hasStopoverConstraint: hasConstraint,
          usesOverlapRoute: !!pat.usesOverlapRoute,
          overlapRouteResult: pat.route || allRes.overlapRouteResult || null,
          savingsVsOneWay: Number(allRes.savingsVsOneWay || 0),
          stopoverRanges: hasConstraint ? ROUTE_STATE.stopoverRanges.slice() : [],
          unconstrainedCheapestFare: hasConstraint ? ROUTE_STATE.unconstrainedSplitFare : null,
          label: lvl.splitCount <= 1
            ? `途中下車し放題（通し1枚・${rangeLabel}対応）`
            : `${lvl.splitBreaks}分割（${lvl.splitCount}枚：${pat.splitStationNames.join('・')}）`,
          shortLabel: lvl.splitCount <= 1
            ? `途中下車し放題(${rangeLabel})`
            : (hasConstraint ? `${lvl.splitBreaks}分割・${rangeLabel}` : `${lvl.splitBreaks}分割（${lvl.splitCount}枚）`),
          boundaries: pat.boundaries.slice(),
          totalFare: pat.totalFare,
          throughFare: allRes.throughFare,
          diffFromThrough: pat.diffFromThrough,
          tickets: pat.tickets
        });
        const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
        if (baseRes) {
          syncRouteToUrl({
            ...baseRes,
            options: {
              mode: ROUTE_STATE.requireOneWay ? 'oneway' : 'shortest',
              useShinkansen: ROUTE_STATE.useShinkansen,
              shinkansenSegments: ROUTE_STATE.shinkansenSegments
            }
          });
          saveRouteHistory(baseRes);
        }
      });
    }

    const clearManualBtn = document.getElementById('btn-clear-manual-splits');
    if (clearManualBtn) {
      clearManualBtn.addEventListener('click', () => {
        ROUTE_STATE.splitModalManualIndices = [];
        hideSplitManualLimitNotice();
        renderSplitModalManualTab();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const favModal = document.getElementById('favorite-save-modal');
        if (favModal && favModal.style.display !== 'none') {
          e.preventDefault();
          closeFavoriteSaveModal();
          return;
        }
        if (ROUTE_STATE.splitModalOpen) {
          e.preventDefault();
          closeSplitCompareModal();
        }
      }
    });
  }

  function renderSplitModalHeader() {
    const subtitleEl = document.getElementById('split-modal-subtitle');
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!subtitleEl || !baseRes) return;

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const fareLabel = getFareTypeLabel(fareType);
    const hasThrough = baseRes.isOneWayTrip !== false && baseRes.fareRules && baseRes.fareRules.isAvailable !== false;
    const throughFare = (window.JR_OPTIMIZER_ENGINE && hasThrough)
      ? window.JR_OPTIMIZER_ENGINE.getTicketPrice(baseRes.fareRules, fareType)
      : 0;
    const pillText = (hasThrough && Number.isFinite(throughFare) && throughFare > 0)
      ? `${fareLabel}・通し ￥${throughFare.toLocaleString()}`
      : `${fareLabel}・通し不可`;

    subtitleEl.innerHTML = `
      <span>${escapeHtml(getStationUiName(baseRes.deptId || baseRes.deptName))} → ${escapeHtml(getStationUiName(baseRes.destId || baseRes.destName))}</span>
      <span class="split-modal-fare-pill">${pillText}</span>
    `;
  }

  function openSplitCompareModal() {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    const check = isRouteEligibleForSplit(baseRes);
    if (!check.eligible) return;

    const modal = document.getElementById('split-compare-modal');
    if (!modal) return;

    ROUTE_STATE.splitModalOpen = true;
    modal.style.display = 'flex';
    renderSplitModalHeader();
    renderStopoverRangeBar(baseRes);
    renderSplitOverlapOptionRow(baseRes, ROUTE_STATE.allSplitsResult);
    switchSplitModalTab(ROUTE_STATE.splitModalTab || 'auto');
    activateModalFocus(modal, modal.querySelector('.split-modal-close'));
  }

  function closeSplitCompareModal() {
    const modal = document.getElementById('split-compare-modal');
    if (modal) {
      modal.style.display = 'none';
      deactivateModalFocus(modal);
    }
    ROUTE_STATE.splitModalOpen = false;
  }

  function switchSplitModalTab(tab) {
    ROUTE_STATE.splitModalTab = (tab === 'manual') ? 'manual' : 'auto';
    document.querySelectorAll('.split-modal-tab').forEach(b => {
      const isAct = b.getAttribute('data-tab') === ROUTE_STATE.splitModalTab;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    const autoPane = document.getElementById('split-tab-auto');
    const manualPane = document.getElementById('split-tab-manual');
    if (autoPane) autoPane.style.display = (ROUTE_STATE.splitModalTab === 'auto') ? 'flex' : 'none';
    if (manualPane) manualPane.style.display = (ROUTE_STATE.splitModalTab === 'manual') ? 'flex' : 'none';

    if (ROUTE_STATE.splitModalTab === 'auto') {
      renderSplitModalAutoTab();
    } else {
      renderSplitModalManualTab();
    }
  }

  function updateModalStopoverFeedbackFromResult(baseRes, allRes) {
    const hasConstraint = Array.isArray(ROUTE_STATE.stopoverRanges) && ROUTE_STATE.stopoverRanges.length > 0;
    if (!hasConstraint) {
      ROUTE_STATE.stopoverInfeasibleReason = null;
      renderStopoverRangeBar(baseRes, null);
      updateRouteSplitActionBar(baseRes);
      return;
    }

    if (!allRes || !allRes.hasValidSolution || !Array.isArray(allRes.levels) || allRes.levels.length === 0) {
      const reason = allRes && allRes.infeasibleReason;
      ROUTE_STATE.stopoverInfeasibleReason = reason || {
        message: '指定した途中下車し放題区間を満たす分割案を構成できませんでした。',
        shinkansenBypassSuggestions: []
      };
      renderStopoverRangeBar(baseRes, {
        type: 'error',
        message: ROUTE_STATE.stopoverInfeasibleReason.message,
        bypassSuggestions: ROUTE_STATE.stopoverInfeasibleReason.shinkansenBypassSuggestions || []
      });
      updateRouteSplitActionBar(baseRes);
      return;
    }

    ROUTE_STATE.stopoverInfeasibleReason = null;
    const bestLevel = allRes.levels[allRes.levels.length - 1];
    const fbMsg = buildStopoverConstraintFeedbackText(
      bestLevel.bestFare,
      allRes.throughFare,
      ROUTE_STATE.unconstrainedSplitFare
    );
    renderStopoverRangeBar(baseRes, {
      type: allRes.throughSatisfiesStopover === false ? 'warn' : 'success',
      message: allRes.throughSatisfiesStopover === false
        ? `${fbMsg} · 通し1枚はゾーン制約等で不可のため分割案のみ表示`
        : fbMsg
    });
    updateRouteSplitActionBar(baseRes);
  }

  function renderSplitModalAutoTab() {
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    const loadingEl = document.getElementById('split-auto-loading');
    const listEl = document.getElementById('split-auto-levels-list');
    const previewEl = document.getElementById('split-auto-preview');
    if (!baseRes || !listEl) return;

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const allowOverlap = !!ROUTE_STATE.allowOverlapAcrossSplits;
    const hasConstraint = Array.isArray(ROUTE_STATE.stopoverRanges) && ROUTE_STATE.stopoverRanges.length > 0;
    const cachedMatchesConstraint = ROUTE_STATE.allSplitsResult &&
      (!!ROUTE_STATE.allSplitsResult.hasStopoverConstraint === hasConstraint) &&
      (!!ROUTE_STATE.allSplitsResult._allowOverlapUsed === allowOverlap) &&
      ROUTE_STATE.allSplitsResult.fareType === fareType;

    renderSplitOverlapOptionRow(baseRes, cachedMatchesConstraint ? ROUTE_STATE.allSplitsResult : undefined);

    if (cachedMatchesConstraint) {
      if (loadingEl) loadingEl.style.display = 'none';
      const cached = ROUTE_STATE.allSplitsResult;
      updateModalStopoverFeedbackFromResult(baseRes, cached);
      renderSplitOverlapOptionRow(baseRes, cached);
      if (!cached.success || (hasConstraint && !cached.hasValidSolution) || !Array.isArray(cached.levels) || cached.levels.length === 0) {
        const fallbackMsg = (cached.infeasibleReason && cached.infeasibleReason.message)
          || ((baseRes.isOneWayTrip === false && !allowOverlap)
            ? '重複区間を含む経路です。上の「分割時に重複経路（最短折り返し）を許可」をオンにすると別切符間の折り返し分割を計算できます。'
            : '分割パターンを計算できませんでした。');
        listEl.innerHTML = `<div class="split-manual-empty">${escapeHtml(fallbackMsg)}</div>`;
        if (previewEl) previewEl.style.display = 'none';
        return;
      }
      paintSplitModalAutoLevels(cached);
      return;
    }

    if (loadingEl) loadingEl.style.display = 'block';
    listEl.innerHTML = '';
    if (previewEl) previewEl.style.display = 'none';

    setTimeout(() => {
      if (!ROUTE_STATE.splitModalOpen) return;
      let allRes = null;
      let unconstrainedRes = null;
      try {
        if (window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns) {
          allRes = window.JR_OPTIMIZER_ENGINE.findAllSplitPatterns(baseRes, {
            fareType,
            maxSplits: 8,
            maxPatternsPerSplit: 20,
            stopoverRanges: ROUTE_STATE.stopoverRanges,
            allowOverlapAcrossSplits: allowOverlap,
            skipGeometry: false
          });
          if (allRes) {
            allRes._allowOverlapUsed = allowOverlap;
          }
        }
        if (hasConstraint && (allowOverlap || (baseRes.fareRules && baseRes.fareRules.isAvailable !== false)) &&
            window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.findOptimalSplitTickets) {
          unconstrainedRes = window.JR_OPTIMIZER_ENGINE.findOptimalSplitTickets(baseRes, {
            fareType,
            allowOverlapAcrossSplits: allowOverlap,
            skipGeometry: true
          });
        }
      } catch (err) {
        console.warn('findAllSplitPatterns failed:', err);
      }

      if (hasConstraint) {
        ROUTE_STATE.unconstrainedSplitFare = (unconstrainedRes && Number.isFinite(unconstrainedRes.cheapestSplitFare))
          ? unconstrainedRes.cheapestSplitFare
          : null;
      } else {
        ROUTE_STATE.unconstrainedSplitFare = null;
      }

      if (loadingEl) loadingEl.style.display = 'none';
      ROUTE_STATE.allSplitsResult = allRes;
      updateModalStopoverFeedbackFromResult(baseRes, allRes);
      renderSplitOverlapOptionRow(baseRes, allRes);

      if (!allRes || !allRes.success || (hasConstraint && !allRes.hasValidSolution) || !Array.isArray(allRes.levels) || allRes.levels.length === 0) {
        const msg = (allRes && allRes.infeasibleReason && allRes.infeasibleReason.message)
          ? allRes.infeasibleReason.message
          : ((baseRes.isOneWayTrip === false && !allowOverlap)
            ? '重複区間を含む経路です。上の「分割時に重複経路（最短折り返し）を許可」をオンにすると別切符間の折り返し分割を計算できます。'
            : (baseRes.fareRules && baseRes.fareRules.isSuburbanOnly && baseRes.fareRules.isAvailable === false
              ? '大都市近郊区間内の一周経路は在来線のみでは発券できません。上の途中下車し放題区間を指定して新幹線組込案を確認できます。'
              : '分割パターンを計算できませんでした。'));
        listEl.innerHTML = `<div class="split-manual-empty">${escapeHtml(msg)}</div>`;
        return;
      }

      // 初期選択: 最も安い段
      let defaultLevelIdx = 0;
      for (let i = 0; i < allRes.levels.length; i++) {
        const lv = allRes.levels[i];
        const canBeatThrough = allRes.throughFare <= 0 || lv.bestFare < allRes.throughFare || allRes.throughSatisfiesStopover === false;
        if (lv.isCheapestOverall && canBeatThrough) {
          defaultLevelIdx = i;
          break;
        }
      }
      ROUTE_STATE.splitModalSelectedLevelIdx = defaultLevelIdx;
      ROUTE_STATE.splitModalSelectedPatternIdx = 0;
      paintSplitModalAutoLevels(allRes);
    }, 10);
  }

  function paintSplitModalAutoLevels(allRes) {
    const listEl = document.getElementById('split-auto-levels-list');
    if (!listEl || !allRes || !Array.isArray(allRes.levels)) return;

    listEl.innerHTML = '';
    const selLevelIdx = Math.min(ROUTE_STATE.splitModalSelectedLevelIdx || 0, allRes.levels.length - 1);
    ROUTE_STATE.splitModalSelectedLevelIdx = selLevelIdx;

    allRes.levels.forEach((lvl, lIdx) => {
      const isSelected = (lIdx === selLevelIdx);
      const hasThrough = Number.isFinite(allRes.throughFare) && allRes.throughFare > 0;
      const isCheapestTag = (lvl.isCheapestOverall && (!hasThrough || lvl.bestFare < allRes.throughFare || allRes.throughSatisfiesStopover === false));
      const isExpanded = ROUTE_STATE.splitModalExpandedLevels.has(lvl.splitCount);
      const patterns = lvl.patterns || [];
      const activePatIdx = isSelected ? Math.min(ROUTE_STATE.splitModalSelectedPatternIdx || 0, Math.max(0, patterns.length - 1)) : 0;
      const previewPat = patterns[activePatIdx] || patterns[0];

      const card = document.createElement('div');
      card.className = 'split-level-card' + (isSelected ? ' is-selected' : '') + (isCheapestTag ? ' is-cheapest' : '');

      const titleText = lvl.splitBreaks === 0
        ? '0分割（通し・1枚）'
        : `${lvl.splitBreaks}分割（${lvl.splitCount}枚）`;

      const cheapestBadgeHtml = isCheapestTag ? '<span class="badge-cheapest">最安</span>' : '';
      const overlapBadgeHtml = (lvl.usesOverlapRoute && lvl.splitBreaks > 0)
        ? '<span class="split-level-badge-overlap">最短折り返し</span>'
        : '';

      let diffBadgeHtml = '';
      if (lvl.splitBreaks === 0) {
        diffBadgeHtml = '<span class="split-diff-badge is-equal">基準</span>';
      } else if (!hasThrough) {
        diffBadgeHtml = '<span class="split-diff-badge is-equal">通し不可</span>';
      } else if (lvl.diffFromThrough < 0) {
        diffBadgeHtml = `<span class="split-diff-badge is-cheaper">-￥${Math.abs(lvl.diffFromThrough).toLocaleString()}</span>`;
      } else if (lvl.diffFromThrough === 0) {
        diffBadgeHtml = '<span class="split-diff-badge is-equal">±￥0</span>';
      } else {
        diffBadgeHtml = `<span class="split-diff-badge is-higher">+￥${lvl.diffFromThrough.toLocaleString()}</span>`;
      }

      const prevLvl = lIdx >= 1 ? allRes.levels[lIdx - 1] : null;
      const showStepDiff = !!(prevLvl && prevLvl.splitBreaks > 0) || (lIdx >= 2);
      const prevSavings = (showStepDiff && lvl.savingsFromPrev > 0)
        ? lvl.savingsFromPrev
        : (showStepDiff && prevLvl ? (prevLvl.bestFare - lvl.bestFare) : 0);
      const stepDiffHtml = (showStepDiff && prevSavings > 0)
        ? `<span class="split-step-diff">前段より -￥${prevSavings.toLocaleString()}</span>`
        : '';

      const hintNames = (lvl.splitBreaks > 0 && previewPat && previewPat.splitStationNames.length > 0)
        ? `分割駅: ${previewPat.splitStationNames.join('・')}`
        : '分割なし（全区間1枚）';

      const isMulti = patterns.length > 1;
      const patternCountText = isMulti
        ? `${patterns.length}パターン ${isExpanded ? '▲' : '▼'}`
        : `${patterns.length}パターン`;

      const rowBtn = document.createElement('button');
      rowBtn.type = 'button';
      rowBtn.className = 'split-level-row';
      rowBtn.innerHTML = `
        <div class="split-level-left">
          <div class="split-level-title-row">
            <span class="split-level-title">${titleText}</span>
            ${cheapestBadgeHtml}
            ${overlapBadgeHtml}
          </div>
          <div class="split-level-stations-hint">${escapeHtml(hintNames)}</div>
        </div>
        <div class="split-level-right">
          <div class="split-level-fare-col">
            <span class="split-level-fare">￥${lvl.bestFare.toLocaleString()}</span>
            <div class="split-diff-row">
              ${diffBadgeHtml}
              ${stepDiffHtml}
            </div>
          </div>
          <span class="split-pattern-count-btn ${isMulti ? 'is-multi' : ''}">${patternCountText}</span>
        </div>
      `;

      rowBtn.addEventListener('click', () => {
        const wasSelected = (ROUTE_STATE.splitModalSelectedLevelIdx === lIdx);
        ROUTE_STATE.splitModalSelectedLevelIdx = lIdx;
        if (!wasSelected) {
          ROUTE_STATE.splitModalSelectedPatternIdx = 0;
        }
        if (isMulti) {
          if (wasSelected || !isExpanded) {
            if (isExpanded && wasSelected) {
              ROUTE_STATE.splitModalExpandedLevels.delete(lvl.splitCount);
            } else {
              ROUTE_STATE.splitModalExpandedLevels.add(lvl.splitCount);
            }
          }
        }
        paintSplitModalAutoLevels(allRes);
      });

      card.appendChild(rowBtn);

      if (isMulti && isExpanded) {
        const drawer = document.createElement('div');
        drawer.className = 'split-patterns-drawer';
        patterns.forEach((p, pIdx) => {
          const optBtn = document.createElement('button');
          optBtn.type = 'button';
          optBtn.className = 'split-pattern-option' + (isSelected && pIdx === activePatIdx ? ' active' : '');
          optBtn.innerHTML = `
            <span class="split-pattern-idx">#${pIdx + 1}</span>
            <span class="split-pattern-stations">${escapeHtml(p.splitStationNames.join(' → '))}</span>
          `;
          optBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            ROUTE_STATE.splitModalSelectedLevelIdx = lIdx;
            ROUTE_STATE.splitModalSelectedPatternIdx = pIdx;
            paintSplitModalAutoLevels(allRes);
          });
          drawer.appendChild(optBtn);
        });
        card.appendChild(drawer);
      }

      listEl.appendChild(card);
    });

    if (allRes.levels.length === 1) {
      const noCheaperEl = document.createElement('div');
      noCheaperEl.className = 'split-auto-no-cheaper-note';
      noCheaperEl.textContent = '通しより安くなる分割購入はありません（途中駅で区切る場合は「途中駅区切り」タブをご利用ください）';
      listEl.appendChild(noCheaperEl);
    }

    renderSplitModalAutoPreview(allRes);
  }

  function renderSplitModalAutoPreview(allRes) {
    const previewEl = document.getElementById('split-auto-preview');
    const titleEl = document.getElementById('split-auto-preview-title');
    const totalEl = document.getElementById('split-auto-preview-total');
    const ticketsEl = document.getElementById('split-auto-preview-tickets');
    const applyBtn = document.getElementById('btn-apply-auto-split');
    if (!previewEl || !ticketsEl || !allRes || !Array.isArray(allRes.levels)) return;

    const lvl = allRes.levels[ROUTE_STATE.splitModalSelectedLevelIdx];
    if (!lvl || !Array.isArray(lvl.patterns) || lvl.patterns.length === 0) {
      previewEl.style.display = 'none';
      return;
    }
    const pIdx = Math.min(ROUTE_STATE.splitModalSelectedPatternIdx || 0, lvl.patterns.length - 1);
    const pat = lvl.patterns[pIdx];

    if (titleEl) {
      const baseTitle = lvl.splitBreaks === 0
        ? '選択中：0分割（通し・1枚）'
        : `選択中：${lvl.splitBreaks}分割（${pat.splitStationNames.join('・')}）`;
      titleEl.innerHTML = escapeHtml(baseTitle) + (pat.usesOverlapRoute ? ' <span class="badge-overlap-route">最短折り返し適用</span>' : '');
    }
    if (totalEl) {
      const hasThrough = Number.isFinite(allRes.throughFare) && allRes.throughFare > 0;
      totalEl.textContent = hasThrough
        ? `合計 ￥${pat.totalFare.toLocaleString()} (${formatDiffText(pat.diffFromThrough)})`
        : `合計 ￥${pat.totalFare.toLocaleString()}（重複折り返し分割）`;
    }

    ticketsEl.innerHTML = '';
    pat.tickets.forEach((t, idx) => {
      const color = CHEAPEST_TICKET_COLORS[idx % CHEAPEST_TICKET_COLORS.length];
      const validText = formatValidDaysLabel(t);
      const coveredLabel = (t.coversStopoverRange && Array.isArray(t.coveredStopoverRanges) && t.coveredStopoverRanges.length > 0)
        ? formatStopoverRangesLabel(t.coveredStopoverRanges)
        : formatStopoverRangesLabel(ROUTE_STATE.stopoverRanges);
      const stopoverUnlimitedHtml = t.coversStopoverRange
        ? `<span class="cheapest-ticket-badge badge-stopover-unlimited">途中下車し放題（${escapeHtml(coveredLabel)}対応）</span>`
        : '';
      const stopoverHtml = t.stopoverAllowed
        ? '<span class="split-stopover-pill is-ok">途中下車可</span>'
        : '<span class="split-stopover-pill is-ng">下車前途無効</span>';
      const fr = t.routeResult && t.routeResult.fareRules;
      const dispDept = (fr && fr.displayDeptName) ? fr.displayDeptName : (t.deptName || '');
      const dispDest = (fr && fr.displayDestName) ? fr.displayDestName : (t.destName || '');
      const marsStr = (t.routeResult && t.routeResult.marsString) ? t.routeResult.marsString : '';

      const item = document.createElement('div');
      item.className = 'split-preview-ticket-item';
      item.style.borderLeft = `4px solid ${color}`;
      item.innerHTML = `
        <div class="split-preview-ticket-top">
          <div class="split-preview-ticket-route">
            <span class="cheapest-ticket-num" style="background:${color};">${idx + 1}</span>
            <span>${escapeHtml(dispDept)} → ${escapeHtml(dispDest)}</span>
            ${stopoverUnlimitedHtml}
          </div>
          <span class="split-preview-ticket-fare">￥${(t.fare || 0).toLocaleString()}</span>
        </div>
        <div class="split-preview-ticket-meta">
          <span>${t.coversStopoverRange ? 'まとめ営業キロ: ' : ''}${t.totalKm ? t.totalKm.toFixed(1) : '0.0'} km</span>
          <span>· ${validText}</span>
          ${stopoverHtml}
          ${marsStr ? `<span>· 経由: ${escapeHtml(marsStr)}</span>` : ''}
        </div>
      `;
      ticketsEl.appendChild(item);
    });

    if (applyBtn) {
      applyBtn.textContent = (lvl.splitCount <= 1) ? '通し（1枚）適用' : '券面・地図へ適用';
    }
    previewEl.style.display = 'flex';
  }

  function showSplitManualLimitNotice(msg) {
    const el = document.getElementById('split-manual-limit-notice');
    if (!el) return;
    el.textContent = msg;
    el.style.display = 'block';
    if (ROUTE_STATE.splitModalLimitTimer) {
      clearTimeout(ROUTE_STATE.splitModalLimitTimer);
    }
    ROUTE_STATE.splitModalLimitTimer = setTimeout(() => {
      el.style.display = 'none';
    }, 2400);
  }

  function hideSplitManualLimitNotice() {
    const el = document.getElementById('split-manual-limit-notice');
    if (el) el.style.display = 'none';
  }

  function renderSplitModalManualTab() {
    renderSplitModalManualSelectedBar();
    renderSplitModalManualStationList();
    renderSplitModalManualResult();
  }

  function renderSplitModalManualSelectedBar() {
    const countEl = document.getElementById('split-manual-selected-count');
    const chipsEl = document.getElementById('split-manual-selected-chips');
    const clearBtn = document.getElementById('btn-clear-manual-splits');
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!chipsEl || !baseRes || !Array.isArray(baseRes.fullSegments)) return;

    const segs = baseRes.fullSegments;
    const nodeIds = [segs[0].from, ...segs.map(s => s.to)];
    const selected = (ROUTE_STATE.splitModalManualIndices || []).slice().sort((a, b) => a - b);

    if (countEl) {
      countEl.textContent = `区切り駅（${selected.length} / ${MAX_MANUAL_SPLIT_STATIONS}駅選択）`;
    }
    if (clearBtn) {
      clearBtn.disabled = (selected.length === 0);
    }

    chipsEl.innerHTML = '';
    selected.forEach((idx, orderIdx) => {
      const stId = nodeIds[idx];
      const st = (typeof STATIONS !== 'undefined' && STATIONS[stId]) ? STATIONS[stId] : null;
      const stName = st ? getStationUiName(st) : stId;

      const chip = document.createElement('span');
      chip.className = 'split-manual-chip';
      chip.innerHTML = `
        <span>${orderIdx + 1}. ${escapeHtml(stName)}</span>
        <button type="button" class="split-manual-chip-remove" aria-label="${escapeHtml(stName)}を解除">✕</button>
      `;
      const rmBtn = chip.querySelector('.split-manual-chip-remove');
      if (rmBtn) {
        rmBtn.addEventListener('click', () => {
          ROUTE_STATE.splitModalManualIndices = ROUTE_STATE.splitModalManualIndices.filter(x => x !== idx);
          hideSplitManualLimitNotice();
          renderSplitModalManualTab();
        });
      }
      chipsEl.appendChild(chip);
    });
  }

  function renderSplitModalManualStationList() {
    const listEl = document.getElementById('split-manual-station-list');
    const filterInput = document.getElementById('split-manual-filter');
    const junctionToggle = document.getElementById('chk-split-manual-junctions-only');
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!listEl || !baseRes || !Array.isArray(baseRes.fullSegments)) return;

    const segs = baseRes.fullSegments;
    const N = segs.length;
    const viaSet = new Set(Array.isArray(baseRes.viaIds) ? baseRes.viaIds : []);
    const queryNorm = filterInput ? normalizeStationText(filterInput.value.trim()) : '';
    const junctionsOnly = !!(junctionToggle && junctionToggle.checked);
    const selectedList = (ROUTE_STATE.splitModalManualIndices || []);

    listEl.innerHTML = '';
    let cumTenths = 0;
    let shownCount = 0;

    for (let idx = 1; idx < N; idx++) {
      const prevSeg = segs[idx - 1];
      const nextSeg = segs[idx];
      cumTenths += Math.round((prevSeg.dist !== undefined ? prevSeg.dist : (prevSeg.km || 0)) * 10);
      const stId = nextSeg.from;
      const st = (typeof STATIONS !== 'undefined' && STATIONS[stId]) ? STATIONS[stId] : null;
      const stName = st ? getStationUiName(st) : stId;
      const isTransfer = prevSeg.lineId !== nextSeg.lineId;
      const isVia = viaSet.has(stId);
      const isMajor = (st && isMajorStation(st)) || (st && Array.isArray(st.lines) && st.lines.length >= 2);

      if (junctionsOnly && !isTransfer && !isVia && !isMajor) continue;

      if (queryNorm) {
        const nameNorm = normalizeStationText(st ? st.name : stName);
        const kanaNorm = st && st.kana ? normalizeStationText(st.kana) : '';
        const enNorm = st && st.en ? normalizeStationText(st.en) : '';
        if (!nameNorm.includes(queryNorm) && !kanaNorm.includes(queryNorm) && !enNorm.includes(queryNorm)) {
          continue;
        }
      }

      shownCount++;
      const selectedOrder = selectedList.indexOf(idx);
      const isSelected = (selectedOrder >= 0);
      const lineText = isTransfer
        ? `${prevSeg.lineName || ''} → ${nextSeg.lineName || ''}`
        : (nextSeg.lineName || prevSeg.lineName || '');
      const dotColor = nextSeg.color || prevSeg.color || '#0284c7';

      let badgesHtml = '';
      if (isSelected) badgesHtml += `<span class="split-station-badge is-selected-order">区切り${selectedOrder + 1}</span>`;
      if (isTransfer) badgesHtml += '<span class="split-station-badge is-transfer">乗換</span>';
      if (isVia) badgesHtml += '<span class="split-station-badge is-via">経由</span>';
      else if (!isTransfer && isMajor) badgesHtml += '<span class="split-station-badge is-major">主要</span>';

      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'split-station-row' + (isSelected ? ' active' : '');
      row.innerHTML = `
        <div class="split-station-left">
          <span class="split-station-line-dot" style="background:${dotColor};"></span>
          <div class="split-station-info">
            <div class="split-station-name-row">
              <span class="split-station-name">${escapeHtml(stName)}</span>
              ${badgesHtml}
            </div>
            <div class="split-station-line-name">${escapeHtml(lineText)}</div>
          </div>
        </div>
        <span class="split-station-km">${(cumTenths / 10).toFixed(1)} km</span>
      `;
      row.addEventListener('click', () => {
        const cur = (ROUTE_STATE.splitModalManualIndices || []).slice();
        const pos = cur.indexOf(idx);
        if (pos >= 0) {
          cur.splice(pos, 1);
          hideSplitManualLimitNotice();
        } else {
          if (cur.length >= MAX_MANUAL_SPLIT_STATIONS) {
            showSplitManualLimitNotice(`最大${MAX_MANUAL_SPLIT_STATIONS}駅（${MAX_MANUAL_SPLIT_STATIONS + 1}枚構成）まで選択できます。不要な駅を解除してから追加してください。`);
            return;
          }
          cur.push(idx);
          cur.sort((a, b) => a - b);
          hideSplitManualLimitNotice();
        }
        ROUTE_STATE.splitModalManualIndices = cur;
        renderSplitModalManualTab();
      });
      listEl.appendChild(row);
    }

    if (shownCount === 0) {
      listEl.innerHTML = '<div class="split-manual-empty">該当する途中駅が見つかりませんでした。</div>';
    }
  }

  function renderSplitModalManualResult() {
    const resultEl = document.getElementById('split-manual-result');
    const baseRes = ROUTE_STATE.baseRouteResult || ROUTE_STATE.lastResult;
    if (!resultEl || !baseRes) return;

    const N = (baseRes.fullSegments || []).length;
    const selected = (ROUTE_STATE.splitModalManualIndices || [])
      .filter(idx => Number.isInteger(idx) && idx >= 1 && idx < N)
      .sort((a, b) => a - b);

    if (selected.length === 0) {
      resultEl.innerHTML = `<div class="split-manual-empty">上のリストから区切る途中駅を1〜${MAX_MANUAL_SPLIT_STATIONS}駅選択してください（最大${MAX_MANUAL_SPLIT_STATIONS + 1}枚構成）。</div>`;
      return;
    }

    const fareType = ROUTE_STATE.currentFareType || 'adult';
    const cacheKey = `${selected.join(',')}:${fareType}`;
    let mRes = ROUTE_STATE.splitModalManualCache.get(cacheKey);
    if (!mRes && window.JR_OPTIMIZER_ENGINE && window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations) {
      mRes = window.JR_OPTIMIZER_ENGINE.evaluateManualSplitAtStations(baseRes, selected, {
        fareType,
        skipGeometry: false
      });
      if (mRes) ROUTE_STATE.splitModalManualCache.set(cacheKey, mRes);
    }

    if (!mRes || !mRes.success) {
      resultEl.innerHTML = `<div class="split-manual-empty">${escapeHtml((mRes && mRes.error) || '選択した駅での分割計算に失敗しました。')}</div>`;
      return;
    }

    const diff = mRes.diffFromThrough;
    const diffClass = diff < 0 ? 'is-cheaper' : (diff === 0 ? 'is-equal' : 'is-higher');
    const diffLabel = formatManualDiffLabel(diff);
    const cardsHtml = mRes.tickets.map((ticket, tIdx) => {
      const color = CHEAPEST_TICKET_COLORS[tIdx % CHEAPEST_TICKET_COLORS.length];
      const title = `${formatCircledIndex(tIdx)} ${tIdx === 0 ? '第1区間' : (tIdx === mRes.tickets.length - 1 ? '最終区間' : `第${tIdx + 1}区間`)}`;
      const validText = formatValidDaysLabel(ticket);
      const stopoverHtml = ticket.stopoverAllowed
        ? '<span class="split-stopover-pill is-ok">途中下車可</span>'
        : '<span class="split-stopover-pill is-ng">下車前途無効</span>';
      const fr = ticket.routeResult && ticket.routeResult.fareRules;
      const dispDept = (fr && fr.displayDeptName) ? fr.displayDeptName : (ticket.deptName || '');
      const dispDest = (fr && fr.displayDestName) ? fr.displayDestName : (ticket.destName || '');
      const marsStr = (ticket.routeResult && ticket.routeResult.marsString) ? ticket.routeResult.marsString : '';
      return `
        <div class="split-manual-ticket-card" style="border-top: 3px solid ${color};">
          <div class="split-manual-ticket-head">
            <span class="split-manual-ticket-role" style="background:${color};">${escapeHtml(title)}</span>
            <span class="split-manual-ticket-fare">￥${(ticket.fare || 0).toLocaleString()}</span>
          </div>
          <div class="split-manual-ticket-stations">${escapeHtml(dispDept)} → ${escapeHtml(dispDest)}</div>
          <div class="split-manual-ticket-specs">
            <span>営業キロ: ${ticket.totalKm ? ticket.totalKm.toFixed(1) : '0.0'} km</span>
            <span>有効日数: ${validText}</span>
          </div>
          <div>${stopoverHtml}</div>
          ${marsStr ? `<div class="split-manual-ticket-via">経由: ${escapeHtml(marsStr)}</div>` : ''}
        </div>
      `;
    }).join('');

    const ticketCount = mRes.tickets.length;
    const zoneNoteHtml = (mRes.hasZoneAdjustment && Array.isArray(mRes.zoneAdjustments) && mRes.zoneAdjustments.length > 0)
      ? `<div class="split-manual-zone-note">${mRes.zoneAdjustments.map(adj => {
          const zoneLabel = escapeHtml(adj.zoneDisplayName || adj.zoneId || '特定都区市内');
          const fromLabel = escapeHtml(adj.fromStationName || '');
          const toLabel = escapeHtml(adj.toStationName || '');
          const savedText = adj.savedFare > 0 ? `-${adj.savedFare.toLocaleString()}円 / ` : '';
          return `<div>${zoneLabel}適用により分割駅を自動調整：${fromLabel} → ${toLabel}（${savedText}分割駅で改札を出ない場合）</div>`;
        }).join('')}</div>`
      : '';
    resultEl.innerHTML = `
      <div class="split-manual-compare-banner">
        <div class="split-manual-compare-fares">
          <span class="split-manual-sum-label">合算（${ticketCount}枚）</span>
          <span class="split-manual-sum-fare">￥${mRes.totalFare.toLocaleString()}</span>
          <span class="split-manual-through-ref">（通し ￥${mRes.throughFare.toLocaleString()}）</span>
        </div>
        <span class="split-manual-diff-pill ${diffClass}">${diffLabel}</span>
      </div>
      ${zoneNoteHtml}
      <div class="split-manual-tickets-grid">
        ${cardsHtml}
      </div>
      <div class="split-preview-actions">
        <button type="button" id="btn-apply-manual-split" class="btn-split-apply">${ticketCount}枚を券面・地図へ適用</button>
      </div>
    `;

    const applyManualBtn = document.getElementById('btn-apply-manual-split');
    if (applyManualBtn) {
      applyManualBtn.addEventListener('click', () => {
        const shortLabel = mRes.splitStationNames.length > 3
          ? `${mRes.splitStationNames.slice(0, 2).join('・')}ほか${mRes.splitStationNames.length - 2}駅で区切り（${ticketCount}枚）`
          : `${mRes.splitStationNames.join('・')}で区切り`;
        applySplitPlanToMainView({
          mode: 'manual',
          label: `${mRes.splitStationNames.join('・')}で区切り（${ticketCount}枚）`,
          shortLabel,
          splitIndices: mRes.splitIndices.slice(),
          totalFare: mRes.totalFare,
          throughFare: mRes.throughFare,
          diffFromThrough: mRes.diffFromThrough,
          tickets: mRes.tickets
        });
      });
    }
  }

  // 最安きっぷ用の切符固有カラーパレット (乗車券1〜6)
  const CHEAPEST_TICKET_COLORS = ['#0284c7', '#ea580c', '#9333ea', '#059669', '#db2777', '#ca8a04'];

  // --- 最安乗車券プラン結果のレンダリング ---
  function renderCheapestPlanResult(optimizerResult, planIdx = 0, ticketIdx = 0) {
    const container = document.getElementById('cheapest-plan-container');
    const resultContainer = document.getElementById('route-result-container');
    const splitActionBar = document.getElementById('route-split-action-bar');
    const splitPanel = document.getElementById('route-split-panel');
    const overlapGuide = document.getElementById('route-overlap-guide');
    if (splitActionBar) splitActionBar.style.display = 'none';
    if (splitPanel) splitPanel.style.display = 'none';
    if (overlapGuide) overlapGuide.style.display = 'none';
    resetSameFareAreaOverlay();
    if (!container) return;
    container.style.display = 'block';
    if (resultContainer) resultContainer.style.display = 'block';
    clearRouteResultStale();

    const plans = optimizerResult.plans;
    if (!plans || plans.length === 0) return;
    if (planIdx >= plans.length) planIdx = 0;

    ROUTE_STATE.cheapestPlanResult = optimizerResult;
    ROUTE_STATE.activePlanIdx = planIdx;
    ROUTE_STATE.activeTicketIdx = ticketIdx;

    const baselineFare = optimizerResult.baselineFare || 0;
    const cheapestFare = optimizerResult.cheapestFare !== undefined ? optimizerResult.cheapestFare : Math.min(...plans.map(p => p.totalFare));

    // 0. 基準運賃比較バー (#cheapest-baseline-bar) ※安くなる場合または複数区間のみコンパクト表示
    const baselineBar = document.getElementById('cheapest-baseline-bar');
    if (baselineBar) {
      const bLegs = optimizerResult.baselineLegs || [];
      const isCheaper = (cheapestFare < baselineFare);
      if (!isCheaper && bLegs.length <= 1) {
        baselineBar.innerHTML = '';
        baselineBar.style.display = 'none';
      } else {
        const legsText = bLegs.length >= 2
          ? bLegs.map(l => `${escapeHtml(l.fromName)}→${escapeHtml(l.toName)} ￥${l.fare.toLocaleString()}`).join(' ＋ ')
          : '';
        baselineBar.innerHTML = `
          <div class="baseline-row-main">
            <span class="baseline-title">通常購入</span>
            <span class="baseline-fare">￥${baselineFare.toLocaleString()}</span>
          </div>
          ${legsText ? `<div class="baseline-legs-detail">${legsText}</div>` : ''}
        `;
        baselineBar.style.display = 'flex';
      }
    }

    // 1. プラン切替タブ (#cheapest-plan-tabs) ※1案のみのときは非表示
    const tabsContainer = document.getElementById('cheapest-plan-tabs');
    if (tabsContainer) {
      tabsContainer.innerHTML = '';
      if (plans.length <= 1) {
        tabsContainer.style.display = 'none';
      } else {
        tabsContainer.style.display = 'flex';
        plans.forEach((p, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cheapest-plan-tab' + (idx === planIdx ? ' active' : '');
          const diff = p.diffFromBaseline !== undefined ? p.diffFromBaseline : (p.totalFare - baselineFare);
          let diffHtml = '';
          if (diff < 0) {
            diffHtml = `<span class="tab-diff negative">-￥${Math.abs(diff).toLocaleString()}</span>`;
          } else if (diff === 0) {
            diffHtml = `<span class="tab-diff zero">±￥0</span>`;
          } else {
            diffHtml = `<span class="tab-diff positive">+￥${diff.toLocaleString()}</span>`;
          }
          let badgeHtml = '';
          if (p.isCheapest || p.totalFare === cheapestFare) {
            badgeHtml = `<span class="badge-cheapest">最安</span>`;
          } else if (p.isBaseline) {
            badgeHtml = `<span class="badge-baseline">通常</span>`;
          }

          btn.innerHTML = `
            <div class="tab-badge-row">
              <div class="cheapest-plan-tab-title">案${idx + 1}</div>
              ${badgeHtml}
            </div>
            <div class="cheapest-plan-tab-fare">￥${p.totalFare.toLocaleString()}</div>
            ${diffHtml}
          `;
          btn.addEventListener('click', () => {
            renderCheapestPlanResult(optimizerResult, idx, 0);
          });
          tabsContainer.appendChild(btn);
        });
      }
    }

    const curPlan = plans[planIdx];

    // 2. 最安サマリーカード (#cheapest-summary-card)
    const totalFareEl = document.getElementById('cheapest-total-fare');
    if (totalFareEl) {
      totalFareEl.textContent = `￥${curPlan.totalFare.toLocaleString()}`;
    }

    const badgeEl = document.getElementById('cheapest-savings-badge');
    if (badgeEl) {
      const diff = curPlan.diffFromBaseline !== undefined ? curPlan.diffFromBaseline : (curPlan.totalFare - baselineFare);

      if (diff < 0) {
        badgeEl.style.display = 'inline-flex';
        badgeEl.className = 'cheapest-savings-badge has-savings';
        badgeEl.textContent = `-￥${Math.abs(diff).toLocaleString()}`;
      } else if (diff === 0 && curPlan.isStopoverFriendly) {
        badgeEl.style.display = 'inline-flex';
        badgeEl.className = 'cheapest-savings-badge stopover-upgrade';
        badgeEl.textContent = '途中下車可';
      } else if (diff > 0) {
        badgeEl.style.display = 'inline-flex';
        badgeEl.className = 'cheapest-savings-badge stopover-upgrade';
        badgeEl.textContent = `+￥${diff.toLocaleString()} 途中下車可`;
      } else {
        badgeEl.style.display = 'none';
        badgeEl.textContent = '';
      }
    }

    const tagsContainer = document.getElementById('cheapest-tags-container');
    if (tagsContainer) {
      tagsContainer.innerHTML = '';
      const rawTags = [...(curPlan.tags || curPlan.strategyTags || [])];
      // 自明・冗長なラベルを除外し、特例・要点のみ表示
      const filteredTags = rawTags.filter(t => {
        if (!t) return false;
        if (t === '最安値プラン' || t === '通常購入' || t === '区間ごと都度買い' || t === '一筆書き＋途中下車' || t === '分割購入') return false;
        if (t.startsWith('最適分割（') || t.startsWith('途中下車不可（')) return false;
        return true;
      });
      tagsContainer.style.display = filteredTags.length > 0 ? 'flex' : 'none';
      filteredTags.forEach(t => {
        const chip = document.createElement('span');
        chip.className = 'cheapest-tag';
        chip.textContent = t;
        tagsContainer.appendChild(chip);
      });
    }

    const expEl = document.getElementById('cheapest-summary-note');
    if (expEl) {
      expEl.textContent = '';
      expEl.style.display = 'none';
    }

    // 3. チケットカード一覧 (#cheapest-tickets-list)
    const ticketsList = document.getElementById('cheapest-tickets-list');
    if (ticketsList) {
      ticketsList.innerHTML = '';

      curPlan.tickets.forEach((t, tIdx) => {
        const card = document.createElement('div');
        card.className = 'cheapest-ticket-card' + (tIdx === ticketIdx ? ' active' : '');
        card.setAttribute('data-ticket-idx', tIdx);

        const ticketColor = CHEAPEST_TICKET_COLORS[tIdx % CHEAPEST_TICKET_COLORS.length];
        card.style.borderLeft = `4px solid ${ticketColor}`;

        const vDays = (t.validDays && t.validDays > 0) ? t.validDays : (t.routeResult?.fareRules?.validityDays || 1);
        const isSuburban = !!(t.routeResult?.fareRules?.isSuburbanOnly);
        const validText = (vDays === 1 || isSuburban) ? '当日限り' : `${vDays}日間`;

        const stopoverBadge = t.stopoverAllowed
          ? '<span class="cheapest-ticket-badge badge-stopover">途中下車可</span>'
          : '';

        const isRound = (t.quantity === 2 || t.role === 'branch-roundtrip' || t.role === 'round_trip' || (t.typeName && (t.typeName.includes('片道×2') || t.typeName.includes('2枚'))));
        const isExt = (t.role === 'extension' || (t.typeName && t.typeName.includes('延長')));

        let typeBadgeHtml = '';
        if (isRound) {
          typeBadgeHtml = '<span class="cheapest-ticket-badge badge-roundtrip">片道×2</span>';
        } else if (isExt) {
          typeBadgeHtml = '<span class="cheapest-ticket-badge badge-extension">延長</span>';
        }

        let stopoverListHtml = '';
        if (t.stopoverStations && t.stopoverStations.length > 0) {
          stopoverListHtml = `<div class="cheapest-ticket-stopover-list">途中下車: ${t.stopoverStations.map(escapeHtml).join('・')}</div>`;
        }

        let extNoticeHtml = '';
        if (t.extensionDropStation) {
          extNoticeHtml = `<div class="cheapest-ticket-extension-notice">※${escapeHtml(t.extensionDropStation)}駅で下車・前途放棄</div>`;
        }

        card.innerHTML = `
          <div class="cheapest-ticket-card-header">
            <div class="cheapest-ticket-title-row">
              <span class="cheapest-ticket-num" style="background:${escapeHtml(ticketColor)};">${tIdx + 1}</span>
              <span class="cheapest-ticket-stations">${escapeHtml(t.deptName || '')} → ${escapeHtml(t.destName || '')}</span>
              ${typeBadgeHtml}
              ${stopoverBadge}
            </div>
            <div class="cheapest-ticket-fare">￥${t.fare.toLocaleString()}</div>
          </div>
          <div class="cheapest-ticket-meta">
            <span>${t.totalKm ? t.totalKm.toFixed(1) : 0} km · ${escapeHtml(validText)}</span>
            ${t.routeResult && t.routeResult.marsString ? `<span><em>${escapeHtml(t.routeResult.marsString)}</em></span>` : ''}
          </div>
          ${(stopoverListHtml || extNoticeHtml || t.description) ? `
          <div class="cheapest-ticket-subinfo">
            ${stopoverListHtml}
            ${extNoticeHtml}
            ${t.description ? `<div class="cheapest-ticket-desc">${escapeHtml(t.description)}</div>` : ''}
          </div>` : ''}
        `;

        makeKeyboardActivatable(card, () => {
          selectCheapestTicket(planIdx, tIdx);
        });

        ticketsList.appendChild(card);
      });
    }

    // 4. 初回選択チケットをマルス券面＆地図に反映
    selectCheapestTicket(planIdx, ticketIdx);
    updateMultiCopyButtonVisibility();
    updateFavoriteSaveButtonsUI();
  }

  // --- 最安プラン内の個別切符選択 ---
  function selectCheapestTicket(planIdx, ticketIdx) {
    const optimizerResult = ROUTE_STATE.cheapestPlanResult;
    if (!optimizerResult || !optimizerResult.plans) return;
    const plan = optimizerResult.plans[planIdx];
    if (!plan || !plan.tickets) return;
    if (ticketIdx >= plan.tickets.length) ticketIdx = 0;

    ROUTE_STATE.activePlanIdx = planIdx;
    ROUTE_STATE.activeTicketIdx = ticketIdx;

    // カードのアクティブ表示切替
    const cards = document.querySelectorAll('.cheapest-ticket-card');
    cards.forEach((c, idx) => {
      if (idx === ticketIdx) c.classList.add('active');
      else c.classList.remove('active');
    });

    const ticket = plan.tickets[ticketIdx];
    if (!ticket || !ticket.routeResult) return;

    ROUTE_STATE.lastResult = ticket.routeResult;

    // マルス券面を描画
    renderMarsTicket(ticket.routeResult);

    // 区間一覧を描画
    const sectionsList = document.getElementById('route-sections-list');
    if (sectionsList) {
      sectionsList.innerHTML = '';
      (ticket.routeResult.sections || []).forEach((sec, secIdx) => {
        const item = document.createElement('div');
        const isDup = sec.isDuplicate;
        item.className = 'route-section-item' + (isDup ? ' is-duplicate' : '');
        item.title = 'クリックでこの区間を地図上で強調表示';

        item.innerHTML = `
          <div class="route-section-bar" style="background:${isDup ? '#dc2626' : escapeHtml(sec.lineColor || '#0284c7')};"></div>
          <div class="route-section-info">
            <div class="route-section-line-name">
              <span>${escapeHtml(sec.lineName)}</span>
              <span class="mars-pill ${isDup ? 'pill-duplicate' : ''}">${isDup ? '重複' : escapeHtml(sec.marsName)}</span>
            </div>
            <div class="route-section-stations">${escapeHtml(getStationUiName(sec.from || sec.deptName))} → ${escapeHtml(getStationUiName(sec.to || sec.destName))} (${sec.stationCount}駅)</div>
          </div>
          <div class="route-section-kilo" style="${isDup ? 'color:#dc2626;font-weight:800;' : ''}">${sec.km.toFixed(1)} km</div>
        `;

        makeKeyboardActivatable(item, () => {
          highlightRouteSection(secIdx);
        });
        sectionsList.appendChild(item);
      });
    }

    fitTicketRowWidth();
    fitTicketViaWidth(ticket.routeResult.marsString || '(直通)');
    fitValidityWidth();
    fitStopoverWidth();

    // 地図マルチ切符ハイライト描画
    drawMultiTicketOnMap(plan, ticketIdx);
  }

  // --- 最安プラン・結果内分割用の地図マルチ切符描画 (切符ごとの色分け＋選択中強調＋切替駅ピン) ---
  function drawMultiTicketOnMap(plan, activeTicketIdx, mapMeta = null) {
    if (!map) return;
    clearSectionHighlight();
    if (!plan || !plan.tickets || plan.tickets.length === 0) return;

    // 背景路線・駅スタイル適用＆切替ボタン表示
    applyRouteBackgroundStyle();

    const routeFeatures = [];
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;

    // 1. まず非アクティブ切符（sub-ticket）のポリラインを追加（下層に描画）
    plan.tickets.forEach((t, tIdx) => {
      if (tIdx === activeTicketIdx) return;
      const res = t.routeResult;
      if (!res) return;

      const ticketColor = CHEAPEST_TICKET_COLORS[tIdx % CHEAPEST_TICKET_COLORS.length];

      // 境界矩形の更新
      if (res.geometryLatlngs) {
        res.geometryLatlngs.forEach(pt => {
          const lat = pt[0], lng = pt[1];
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        });
      }

      const allChains = res.normalPolylines || (res.geometryLatlngs ? [res.geometryLatlngs] : []);
      allChains.forEach(chain => {
        const coords = chain.map(pt => [pt[1], pt[0]]);
        if (coords.length >= 2) {
          routeFeatures.push({
            type: 'Feature',
            properties: { routeType: 'sub-ticket', ticketColor },
            geometry: { type: 'LineString', coordinates: coords }
          });
        }
      });
      if (res.shinkansenPolylines) {
        res.shinkansenPolylines.forEach(chain => {
          const coords = chain.map(pt => [pt[1], pt[0]]);
          if (coords.length >= 2) {
            routeFeatures.push({
              type: 'Feature',
              properties: { routeType: 'sub-ticket', ticketColor },
              geometry: { type: 'LineString', coordinates: coords }
            });
          }
        });
      }
    });

    // 2. 最後に選択中切符（activeTicket）のポリラインを追加（最前面に描画）
    const activeTicket = plan.tickets[activeTicketIdx];
    if (activeTicket && activeTicket.routeResult) {
      const res = activeTicket.routeResult;
      const activeColor = CHEAPEST_TICKET_COLORS[activeTicketIdx % CHEAPEST_TICKET_COLORS.length];

      if (res.geometryLatlngs) {
        res.geometryLatlngs.forEach(pt => {
          const lat = pt[0], lng = pt[1];
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        });
      }

      const normalChains = res.normalPolylines || (res.geometryLatlngs ? [res.geometryLatlngs] : []);
      normalChains.forEach(chain => {
        const coords = chain.map(pt => [pt[1], pt[0]]);
        if (coords.length >= 2) {
          routeFeatures.push({
            type: 'Feature',
            properties: { routeType: 'conventional', ticketColor: activeColor },
            geometry: { type: 'LineString', coordinates: coords }
          });
        }
      });

      if (res.shinkansenPolylines) {
        res.shinkansenPolylines.forEach(chain => {
          const coords = chain.map(pt => [pt[1], pt[0]]);
          if (coords.length >= 2) {
            routeFeatures.push({
              type: 'Feature',
              properties: { routeType: 'shinkansen', ticketColor: activeColor },
              geometry: { type: 'LineString', coordinates: coords }
            });
          }
        });
      }

      if (res.duplicatePolylines) {
        res.duplicatePolylines.forEach(chain => {
          const coords = chain.map(pt => [pt[1], pt[0]]);
          if (coords.length >= 2) {
            routeFeatures.push({
              type: 'Feature',
              properties: { routeType: 'duplicate', ticketColor: activeColor },
              geometry: { type: 'LineString', coordinates: coords }
            });
          }
        });
      }
    }

    const routeSource = map.getSource('route-source');
    if (routeSource) {
      routeSource.setData({
        type: 'FeatureCollection',
        features: routeFeatures
      });
    }
    applyRouteHighlightLabelAvoidance(routeFeatures);

    // 3. ピンの配置 (WebGL レイヤー route-pins-source)
    const pinFeatures = [];
    const metaSource = mapMeta || ROUTE_STATE.cheapestPlanResult || {};
    const deptId = metaSource.deptId || (plan.tickets[0] && plan.tickets[0].deptId) || '';
    const finalDestId = metaSource.destId || (plan.tickets[plan.tickets.length - 1] && plan.tickets[plan.tickets.length - 1].destId) || '';
    const deptSt = STATIONS[deptId];
    if (deptSt) {
      pinFeatures.push({
        type: 'Feature',
        properties: {
          pinType: 'dept',
          label: '発',
          title: deptSt.name,
          color: '#16a34a',
          radius: 13,
          stationId: deptSt.id
        },
        geometry: {
          type: 'Point',
          coordinates: [deptSt.lng, deptSt.lat]
        }
      });
    }

    // 行きたい駅（または経由駅）ピン
    const visitIds = metaSource.visitIds || [];
    visitIds.forEach((vId, idx) => {
      const vSt = STATIONS[vId];
      if (!vSt || vId === deptId) return;
      pinFeatures.push({
        type: 'Feature',
        properties: {
          pinType: 'via',
          label: (idx + 1).toString(),
          title: `${mapMeta ? '経由駅' : '行きたい駅'}${idx + 1}: ${vSt.name}`,
          color: '#0284c7',
          radius: 12,
          stationId: vId
        },
        geometry: {
          type: 'Point',
          coordinates: [vSt.lng, vSt.lat]
        }
      });
    });

    // 複数切符時の切替・分岐駅ピン（例：蕨、大宮、山科、米原、熱海等）
    const addedBoundaryStations = new Set();
    if (plan.tickets.length >= 2) {
      plan.tickets.forEach(ticket => {
        const checkIds = [ticket.deptId, ticket.destId].filter(Boolean);
        checkIds.forEach(stId => {
          if (stId === deptId || stId === finalDestId || visitIds.includes(stId) || addedBoundaryStations.has(stId)) return;
          const st = STATIONS[stId];
          if (!st) return;
          addedBoundaryStations.add(stId);
          pinFeatures.push({
            type: 'Feature',
            properties: {
              pinType: 'junction',
              label: '分',
              title: `切符切替・途中下車: ${st.name}`,
              color: '#ea580c',
              radius: 12,
              stationId: stId
            },
            geometry: {
              type: 'Point',
              coordinates: [st.lng, st.lat]
            }
          });
        });
      });
    }

    // 延長購入先駅ピン（本来の下車駅と切符終点が異なる場合）
    plan.tickets.forEach(ticket => {
      if (ticket.extensionDropStation && ticket.destId) {
        const destSt = STATIONS[ticket.destId];
        if (destSt && !addedBoundaryStations.has(ticket.destId) && ticket.destId !== deptId && !visitIds.includes(ticket.destId)) {
          addedBoundaryStations.add(ticket.destId);
          pinFeatures.push({
            type: 'Feature',
            properties: {
              pinType: 'extension',
              label: '延',
              title: `延長購入先: ${destSt.name}（${ticket.extensionDropStation}で下車）`,
              color: '#9333ea',
              radius: 12,
              stationId: destSt.id
            },
            geometry: {
              type: 'Point',
              coordinates: [destSt.lng, destSt.lat]
            }
          });
        }
      }
    });

    // 最終着駅（非周遊時など）のピン
    const displayDestId = (finalDestId && finalDestId !== deptId && !visitIds.includes(finalDestId) && !addedBoundaryStations.has(finalDestId))
      ? finalDestId
      : (activeTicket && activeTicket.destId && activeTicket.destId !== deptId && !visitIds.includes(activeTicket.destId) && !addedBoundaryStations.has(activeTicket.destId) ? activeTicket.destId : null);
    if (displayDestId) {
      const destSt = STATIONS[displayDestId];
      if (destSt) {
        pinFeatures.push({
          type: 'Feature',
          properties: {
            pinType: 'dest',
            label: '着',
            title: destSt.name,
            color: '#dc2626',
            radius: 13,
            stationId: destSt.id
          },
          geometry: {
            type: 'Point',
            coordinates: [destSt.lng, destSt.lat]
          }
        });
      }
    }

    const pinsSource = map.getSource('route-pins-source');
    if (pinsSource) {
      pinsSource.setData({
        type: 'FeatureCollection',
        features: pinFeatures
      });
    }

    // 全経路の自動フィット (FitBounds)
    if (minLng !== Infinity && maxLng !== -Infinity && minLat !== Infinity && maxLat !== -Infinity) {
      map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
        padding: getVisibleMapPadding(60),
        maxZoom: 13,
        duration: 800
      });
    }
  }

  function showRouteError(msg) {
    const errorEl = document.getElementById('route-error-msg');
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.style.display = 'block';
    }
    setSearchButtonEnabled(true);
  }

  function clearRouteEngineUI() {
    const currentMode = ROUTE_STATE.searchMode || 'route';

    const deptInput = document.getElementById('route-dept-input');
    const destInput = document.getElementById('route-dest-input');
    if (deptInput) clearStationInputValue(deptInput);
    if (destInput) clearStationInputValue(destInput);

    const viaContainer = document.getElementById('route-via-container');
    if (viaContainer) viaContainer.innerHTML = '';

    const errorMsg = document.getElementById('route-error-msg');
    if (errorMsg) errorMsg.style.display = 'none';

    const resultContainer = document.getElementById('route-result-container');
    if (resultContainer) resultContainer.style.display = 'none';
    const routePanelClear = document.getElementById('route-panel');
    if (routePanelClear) routePanelClear.classList.remove('has-120mm-ticket');
    const ticketCardClear = document.getElementById('mars-ticket-card');
    if (ticketCardClear) {
      ticketCardClear.classList.remove('is-120mm');
      const wrapperClear = ticketCardClear.closest('.mars-ticket-wrapper');
      if (wrapperClear) wrapperClear.classList.remove('is-120mm');
    }
    clearRouteResultStale();

    // 結果内分割パネル＆アクションバー＆重複ガイドの非表示＆初期化
    closeSplitCompareModal();
    resetSameFareAreaOverlay();
    const splitActionBar = document.getElementById('route-split-action-bar');
    if (splitActionBar) splitActionBar.style.display = 'none';
    const stopoverRangeBar = document.getElementById('stopover-range-bar');
    if (stopoverRangeBar) stopoverRangeBar.style.display = 'none';
    renderStopoverRangeFeedback(null);
    const splitStopoverDiff = document.getElementById('route-split-stopover-diff');
    if (splitStopoverDiff) {
      splitStopoverDiff.textContent = '';
      splitStopoverDiff.style.display = 'none';
    }
    const splitStatusWrap = document.getElementById('route-split-action-status-wrap');
    if (splitStatusWrap) splitStatusWrap.style.display = 'none';
    const clearActionBtn = document.getElementById('btn-clear-stopover-action');
    if (clearActionBtn) clearActionBtn.style.display = 'none';
    const splitStatus = document.getElementById('route-split-action-status');
    if (splitStatus) {
      splitStatus.textContent = '';
      splitStatus.classList.remove('is-error');
    }
    const splitPanel = document.getElementById('route-split-panel');
    if (splitPanel) splitPanel.style.display = 'none';
    const splitTabs = document.getElementById('route-split-tabs');
    if (splitTabs) splitTabs.innerHTML = '';
    const splitTicketsList = document.getElementById('route-split-tickets-list');
    if (splitTicketsList) {
      splitTicketsList.innerHTML = '';
      splitTicketsList.style.display = 'none';
    }
    const overlapGuide = document.getElementById('route-overlap-guide');
    if (overlapGuide) overlapGuide.style.display = 'none';

    // 最安プランコンテナの非表示＆初期化
    const cheapestContainer = document.getElementById('cheapest-plan-container');
    if (cheapestContainer) cheapestContainer.style.display = 'none';
    const cheapestTabs = document.getElementById('cheapest-plan-tabs');
    if (cheapestTabs) cheapestTabs.innerHTML = '';
    const cheapestTickets = document.getElementById('cheapest-tickets-list');
    if (cheapestTickets) cheapestTickets.innerHTML = '';
    const cheapestTags = document.getElementById('cheapest-tags-container');
    if (cheapestTags) cheapestTags.innerHTML = '';
    const cheapestNote = document.getElementById('cheapest-summary-note');
    if (cheapestNote) {
      cheapestNote.textContent = '';
      cheapestNote.style.display = 'none';
    }
    const baselineBar = document.getElementById('cheapest-baseline-bar');
    if (baselineBar) {
      baselineBar.innerHTML = '';
      baselineBar.style.display = 'none';
    }

    // 新幹線区間指定と手動入力のリセット（モードや最安オプション設定は維持）
    ROUTE_STATE.useShinkansen = false;
    ROUTE_STATE.shinkansenSegments = [];
    ROUTE_STATE.currentFareType = 'adult';
    ROUTE_STATE.lastResult = null;
    ROUTE_STATE.baseRouteResult = null;
    ROUTE_STATE.routeSplitResult = null;
    ROUTE_STATE.allSplitsResult = null;
    ROUTE_STATE.appliedSplitPlan = null;
    ROUTE_STATE.activeSplitIdx = -1;
    ROUTE_STATE.activeSplitTicketIdx = 0;
    ROUTE_STATE.splitModalSelectedLevelIdx = 0;
    ROUTE_STATE.splitModalSelectedPatternIdx = 0;
    ROUTE_STATE.splitModalExpandedLevels.clear();
    ROUTE_STATE.splitModalManualIndices = [];
    ROUTE_STATE.splitModalManualCache.clear();
    ROUTE_STATE.allowOverlapAcrossSplits = false;
    ROUTE_STATE.pendingAllowOverlapAcrossSplits = null;
    ROUTE_STATE.pendingAutoApplyOverlapSplit = false;
    const allowOverlapChk = document.getElementById('chk-allow-overlap-across-splits');
    if (allowOverlapChk) allowOverlapChk.checked = false;
    const overlapOptRow = document.getElementById('split-overlap-option-row');
    if (overlapOptRow) overlapOptRow.style.display = 'none';
    ROUTE_STATE.stopoverRanges = [];
    ROUTE_STATE.stopoverInfeasibleReason = null;
    ROUTE_STATE.stopoverLastFeedback = null;
    ROUTE_STATE.unconstrainedSplitFare = null;
    ROUTE_STATE.pendingStopoverRanges = null;
    ROUTE_STATE.cheapestPlanResult = null;
    ROUTE_STATE.activePlanIdx = 0;
    ROUTE_STATE.activeTicketIdx = 0;
    updateMultiCopyButtonVisibility();
    updateFavoriteSaveButtonsUI();
    closeFavoriteSaveModal();
    pairReversedMap.clear();

    try {
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      } else if (window.location.hash) {
        window.location.replace('#');
      }
    } catch (e) {}

    const shinkansenChk = document.getElementById('chk-use-shinkansen');
    if (shinkansenChk) shinkansenChk.checked = false;

    const shPanel = document.getElementById('shinkansen-segments-panel');
    const shToggleBtn = document.getElementById('btn-toggle-shinkansen-segments');
    if (shPanel) shPanel.style.display = 'none';
    if (shToggleBtn) shToggleBtn.textContent = '特定区間新幹線指定 ▼';

    const fareBtns = document.querySelectorAll('.fare-type-btn');
    fareBtns.forEach(b => {
      if (b.getAttribute('data-type') === 'adult') b.classList.add('active');
      else b.classList.remove('active');
    });

    const childStamp = document.getElementById('ticket-child-stamp');
    if (childStamp) childStamp.style.display = 'none';
    const studentCert = document.getElementById('ticket-student-cert');
    if (studentCert) studentCert.style.display = 'none';
    const stationsRow = document.getElementById('ticket-stations-row');
    if (stationsRow) stationsRow.style.transform = 'none';
    const stationsInner = document.getElementById('ticket-stations-inner');
    if (stationsInner) stationsInner.style.transform = '';
    const deptName = document.getElementById('ticket-dept-name');
    if (deptName) deptName.style.transform = '';
    const destName = document.getElementById('ticket-dest-name');
    if (destName) destName.style.transform = '';
    const viaRow = document.getElementById('ticket-via-row');
    if (viaRow) {
      viaRow.style.fontSize = '';
      viaRow.classList.remove('is-truncated');
      viaRow.removeAttribute('data-full-via');
    }
    hideTicketViaTooltip();
    const ruleTags = document.getElementById('rule-tags-container');
    if (ruleTags) ruleTags.innerHTML = '';

    const shFromInput = document.getElementById('shinkansen-from-input');
    const shToInput = document.getElementById('shinkansen-to-input');
    if (shFromInput) clearStationInputValue(shFromInput);
    if (shToInput) clearStationInputValue(shToInput);
    lastStationListIds = '';
    renderShinkansenSegmentsList();
    updateShinkansenCandidateChips();

    // モードボタンのアクティブ状態を維持
    document.querySelectorAll('.route-mode-btn').forEach(b => {
      if (b.getAttribute('data-mode') === currentMode) {
        b.classList.add('active');
      } else {
        b.classList.remove('active');
      }
    });

    const routePanel = document.getElementById('route-panel');
    if (routePanel) {
      routePanel.classList.remove('has-result', 'mobile-sheet-half', 'mobile-sheet-full', 'mobile-sheet-mini', 'is-editing', 'is-suspended');
      delete routePanel.dataset.suspendedSnap;
      routePanel.style.transform = '';
      routePanel.style.transition = '';
    }

    const summaryFare = document.getElementById('route-summary-fare');
    if (summaryFare) summaryFare.textContent = '';

    clearRouteMapLayers();

    // モードUIと整合性を再適用（周遊時の1行追加、着駅行の表示/非表示など）
    updateRouteModeUI(currentMode);

    setSearchButtonEnabled(true);
  }

  function resetAllMapStyles() {
    if (!map) return;
    if (isReachMapActive()) {
      applyReachBackgroundStyle();
      return;
    }
    if (map.getLayer('conventional-lines')) {
      map.setLayoutProperty('conventional-lines', 'visibility', 'visible');
      map.setPaintProperty('conventional-lines', 'line-opacity', 0.95);
    }
    if (map.getLayer('shinkansen-lines-casing')) {
      map.setLayoutProperty('shinkansen-lines-casing', 'visibility', 'visible');
      map.setPaintProperty('shinkansen-lines-casing', 'line-opacity', 1.0);
    }
    if (map.getLayer('shinkansen-lines-dash')) {
      map.setLayoutProperty('shinkansen-lines-dash', 'visibility', 'visible');
      map.setPaintProperty('shinkansen-lines-dash', 'line-opacity', 1.0);
    }
    if (map.getLayer('line-labels')) {
      map.setPaintProperty('line-labels', 'text-opacity', getLineLabelsOpacityExpression());
    }
    [...TRANSFER_CONNECTOR_LAYERS, ...STATION_DOT_LAYERS, ...STATION_COLLIDER_LAYERS].forEach(id => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', 'visible');
      }
    });
    LOCAL_LABEL_LAYER_IDS.forEach(id => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'icon-ignore-placement', false);
      }
    });
    applyShinkansenVisibility();
  }

  // 経路ハイライト表示時、駅名ラベルが太いハイライト線と重ならないよう退避・縁取り強化
  function applyRouteHighlightLabelAvoidance(routeFeatures) {
    if (!map) return;
    const isMobile = (typeof window !== 'undefined' && window.innerWidth <= 768);
    const localDefaultPadding = {};
    getLocalDotTierConfigs(isMobile).forEach(cfg => {
      localDefaultPadding[cfg.labelLayerId] = cfg.textPadding;
    });
    const baseOffsets = {
      'major-mega-labels': 0.65,
      'major-tier2-labels': 0.70
    };
    LOCAL_LABEL_LAYER_IDS.forEach(id => { baseOffsets[id] = 0.85; });

    const hasHighlight = Array.isArray(routeFeatures) && routeFeatures.length > 0;
    if (!hasHighlight) {
      STATION_LABEL_LAYERS.forEach(id => {
        if (!map.getLayer(id)) return;
        try {
          map.setLayoutProperty(id, 'text-anchor', 'left');
          map.setLayoutProperty(id, 'text-offset', [baseOffsets[id] || 0.75, 0]);
          const origPad = (id in localDefaultPadding) ? localDefaultPadding[id] : 8;
          map.setLayoutProperty(id, 'text-padding', origPad);
          map.setPaintProperty(id, 'text-halo-width', 2.5);
          map.setPaintProperty(id, 'text-halo-blur', 0.5);
        } catch (e) {}
      });
      return;
    }

    // ハイライト線を収集して各駅の直近進行方向（東西寄りか南北寄りか）を算出
    const segs = [];
    for (let fi = 0; fi < routeFeatures.length; fi++) {
      const f = routeFeatures[fi];
      if (!f || !f.geometry || f.geometry.type !== 'LineString') continue;
      const coords = f.geometry.coordinates;
      for (let i = 0; i < coords.length - 1; i++) {
        const a = coords[i], b = coords[i + 1];
        segs.push([a[0], a[1], b[0], b[1]]);
      }
    }

    // 東西寄りのハイライト線近傍（0.8km以内）にある駅はラベルを上（anchor: "bottom"）へ退避
    const horizontalStIds = [];
    if (segs.length > 0) {
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (s[0] < minLng) minLng = s[0]; if (s[0] > maxLng) maxLng = s[0];
        if (s[2] < minLng) minLng = s[2]; if (s[2] > maxLng) maxLng = s[2];
        if (s[1] < minLat) minLat = s[1]; if (s[1] > maxLat) maxLat = s[1];
        if (s[3] < minLat) minLat = s[3]; if (s[3] > maxLat) maxLat = s[3];
      }
      const padLng = 0.012, padLat = 0.010;
      const THRESH_M = 800;
      for (const stId in STATIONS) {
        const st = STATIONS[stId];
        if (st.lng < minLng - padLng || st.lng > maxLng + padLng || st.lat < minLat - padLat || st.lat > maxLat + padLat) continue;
        const kx = 111320 * Math.cos(st.lat * Math.PI / 180);
        const ky = 111320;
        let bestD = Infinity, bestDx = 0, bestDy = 0;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (st.lng < Math.min(s[0], s[2]) - padLng || st.lng > Math.max(s[0], s[2]) + padLng) continue;
          if (st.lat < Math.min(s[1], s[3]) - padLat || st.lat > Math.max(s[1], s[3]) + padLat) continue;
          const ax = (s[0] - st.lng) * kx, ay = (s[1] - st.lat) * ky;
          const bx = (s[2] - st.lng) * kx, by = (s[3] - st.lat) * ky;
          const dx = bx - ax, dy = by - ay;
          const l2 = dx * dx + dy * dy;
          const t = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
          const d = Math.hypot(ax + t * dx, ay + t * dy);
          if (d < bestD) { bestD = d; bestDx = Math.abs(dx); bestDy = Math.abs(dy); }
        }
        if (bestD <= THRESH_M && bestDx > bestDy * 1.15) {
          horizontalStIds.push(st.id);
        }
      }
    }

    const useMatch = horizontalStIds.length > 0;
    STATION_LABEL_LAYERS.forEach(id => {
      if (!map.getLayer(id)) return;
      try {
        const rightOff = (baseOffsets[id] || 0.75) + 0.35;
        if (useMatch) {
          map.setLayoutProperty(id, 'text-anchor', [
            'match', ['get', 'id'], horizontalStIds, 'bottom', 'left'
          ]);
          map.setLayoutProperty(id, 'text-offset', [
            'match', ['get', 'id'], horizontalStIds, ['literal', [0, -1.15]], ['literal', [rightOff, 0]]
          ]);
        } else {
          map.setLayoutProperty(id, 'text-anchor', 'left');
          map.setLayoutProperty(id, 'text-offset', [rightOff, 0]);
        }
        const origPad = (id in localDefaultPadding) ? localDefaultPadding[id] : 8;
        map.setLayoutProperty(id, 'text-padding', Math.max(3, origPad - 3));
        map.setPaintProperty(id, 'text-halo-width', 3.4);
        map.setPaintProperty(id, 'text-halo-blur', 0.25);
      } catch (e) {}
    });
  }

  function clearRouteMapLayers() {
    clearSectionHighlight();
    clearSameFareAreaMapLayers();
    ROUTE_STATE.lastResult = null;
    updateRouteBgButtonUI();

    // 経路ハイライト GeoJSON をクリア
    const routeSource = map && map.getSource('route-source');
    if (routeSource) {
      routeSource.setData({
        type: 'FeatureCollection',
        features: []
      });
    }
    applyRouteHighlightLabelAvoidance([]);

    // 発・経由・着ピン WebGL レイヤーをクリア
    const pinsSource = map && map.getSource('route-pins-source');
    if (pinsSource) {
      pinsSource.setData({
        type: 'FeatureCollection',
        features: []
      });
    }

    // 地図の通常スタイルおよび駅マーカーを復元
    resetAllMapStyles();
  }

  // 全体ルートレイヤーの透明度制御 (区間強調時は薄く減光)
  function setRouteLayersDimmed(dimmed) {
    if (!map) return;
    const opGlow = dimmed ? 0.18 : 0.7;
    const opCore = dimmed ? 0.28 : 1.0;
    const opShine = dimmed ? 0.22 : 0.95;
    const opShinkansenGlow = dimmed ? 0.18 : 0.75;
    const opDuplicateGlow = dimmed ? 0.20 : 0.8;
    const opSubGlow = dimmed ? 0.12 : 0.45;
    const opSubCore = dimmed ? 0.18 : 0.72;

    const layerMap = [
      { id: 'route-sub-glow', op: opSubGlow },
      { id: 'route-sub-core', op: opSubCore },
      { id: 'route-glow', op: opGlow },
      { id: 'route-core', op: opCore },
      { id: 'route-shine', op: opShine },
      { id: 'route-shinkansen-glow', op: opShinkansenGlow },
      { id: 'route-shinkansen-core', op: opCore },
      { id: 'route-shinkansen-stripe', op: opShine },
      { id: 'route-duplicate-glow', op: opDuplicateGlow },
      { id: 'route-duplicate-core', op: opCore },
      { id: 'route-duplicate-stripe', op: opShine }
    ];

    layerMap.forEach(({ id, op }) => {
      if (map.getLayer(id)) {
        map.setPaintProperty(id, 'line-opacity', op);
      }
    });
  }

  // 選択路線区間の強調ハイライト解除
  function clearSectionHighlight() {
    ROUTE_STATE.selectedSectionIdx = -1;

    // 全体ルートの透明度を元に戻す
    setRouteLayersDimmed(false);

    // 強調ハイライト GeoJSON をクリア
    const focusSource = map && map.getSource('route-section-focus-source');
    if (focusSource) {
      focusSource.setData({
        type: 'FeatureCollection',
        features: []
      });
    }

    // 始終点マーカーをクリア
    const epSource = map.getSource('route-section-endpoints-source');
    if (epSource) {
      epSource.setData({ type: 'FeatureCollection', features: [] });
    }
    if (ROUTE_STATE.sectionFocusMarkers && ROUTE_STATE.sectionFocusMarkers.length > 0) {
      ROUTE_STATE.sectionFocusMarkers.forEach(m => {
        try { m.remove(); } catch (e) {}
      });
      ROUTE_STATE.sectionFocusMarkers = [];
    }

    // カードの選択状態・バッジを除去
    const items = document.querySelectorAll('.route-section-item');
    items.forEach(item => {
      item.classList.remove('is-selected');
      const badge = item.querySelector('.section-focus-badge');
      if (badge) badge.remove();
    });
  }

  // 選択路線区間の強調ハイライト表示
  function highlightRouteSection(secIdx) {
    if (!map || !ROUTE_STATE.lastResult) return;
    const result = ROUTE_STATE.lastResult;
    const sections = result.sections || [];
    const sec = sections[secIdx];
    if (!sec) return;

    // 同じカードをクリックした場合は解除 (トグル操作)
    if (ROUTE_STATE.selectedSectionIdx === secIdx) {
      clearSectionHighlight();
      return;
    }

    // まず前回の選択をクリア
    clearSectionHighlight();
    ROUTE_STATE.selectedSectionIdx = secIdx;

    // 1. 全体ルートハイライト層を減光
    setRouteLayersDimmed(true);

    // 2. リストカードの見た目を更新 (is-selected 付与 & 強調表示中バッジ)
    const items = document.querySelectorAll('.route-section-item');
    if (items[secIdx]) {
      items[secIdx].classList.add('is-selected');
      const lineNameEl = items[secIdx].querySelector('.route-section-line-name');
      if (lineNameEl && !lineNameEl.querySelector('.section-focus-badge')) {
        const badge = document.createElement('span');
        badge.className = 'section-focus-badge';
        badge.textContent = '強調表示中';
        lineNameEl.appendChild(badge);
      }
      items[secIdx].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    // 3. 該当区間の実線路ポリライン座標の取得 & GeoJSON 描画
    let coords = [];
    if (sec.coords && sec.coords.length >= 2) {
      coords = sec.coords.map(pt => [pt[1], pt[0]]);
    } else if (sec.stations && sec.stations.length >= 2) {
      sec.stations.forEach(stId => {
        const st = STATIONS[stId];
        if (st) coords.push([st.lng, st.lat]);
      });
    }

    const focusSource = map.getSource('route-section-focus-source');
    if (focusSource && coords.length >= 2) {
      focusSource.setData({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: coords
          }
        }]
      });
    }

    // 4. 始点駅・終点駅の専用マーカー＋駅名ラベル (ネイティブ GeoJSON circle & symbol レイヤーで 0px ズレ保証)
    const endpointIds = [sec.from, sec.to].filter(Boolean);
    const endpointFeatures = [];
    endpointIds.forEach((stId) => {
      const st = STATIONS[stId];
      if (!st) return;
      endpointFeatures.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [st.lng, st.lat]
        },
        properties: {
          name: getStationUiName(st)
        }
      });
    });

    const epSource = map.getSource('route-section-endpoints-source');
    if (epSource) {
      epSource.setData({
        type: 'FeatureCollection',
        features: endpointFeatures
      });
    }

    // 5. 該当区間のバウンディングボックスへ map.fitBounds でズーム & パン移動
    const fitCoords = coords.length > 0 ? coords : endpointIds.map(id => [STATIONS[id].lng, STATIONS[id].lat]).filter(p => p[0] && p[1]);
    if (fitCoords.length > 0) {
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      fitCoords.forEach(pt => {
        const lng = pt[0], lat = pt[1];
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      });

      if (minLng !== Infinity) {
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
          padding: getVisibleMapPadding(60),
          maxZoom: 14.5,
          duration: 800
        });
      }
    }
  }

  // 重複区間への自動フォーカス (ズーム & パン)
  function focusDuplicateSections(result) {
    if (!result || !map) return;
    const dupCoords = [];
    if (result.duplicatePolylines && result.duplicatePolylines.length > 0) {
      result.duplicatePolylines.forEach(chain => {
        chain.forEach(pt => dupCoords.push([pt[1], pt[0]]));
      });
    }
    if (dupCoords.length === 0 && result.duplicateStationIds && result.duplicateStationIds.length > 0) {
      result.duplicateStationIds.forEach(id => {
        const st = STATIONS[id];
        if (st) dupCoords.push([st.lng, st.lat]);
      });
    }
    if (dupCoords.length > 0) {
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      dupCoords.forEach(pt => {
        const lng = pt[0], lat = pt[1];
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      });
      if (minLng !== Infinity) {
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
          padding: getVisibleMapPadding(60),
          maxZoom: 13,
          duration: 800
        });
      }
    }
  }

  function drawRouteOnMap(result) {
    if (!map) return;
    clearSectionHighlight();
    if (!result || !result.geometryLatlngs || result.geometryLatlngs.length === 0) return;

    ROUTE_STATE.lastResult = result;

    // 1. 背景路線・駅スタイル適用＆切替ボタン表示
    applyRouteBackgroundStyle();

    // 2. 経路ポリライン FeatureCollection の構築
    const routeFeatures = [];

    // 通常区間
    const normalCoordsList = result.normalPolylines
      ? result.normalPolylines
      : (result.geometryLatlngs && result.geometryLatlngs.length > 0 ? [result.geometryLatlngs] : []);

    normalCoordsList.forEach(chain => {
      const coords = chain.map(pt => [pt[1], pt[0]]);
      if (coords.length >= 2) {
        routeFeatures.push({
          type: 'Feature',
          properties: { routeType: 'conventional' },
          geometry: { type: 'LineString', coordinates: coords }
        });
      }
    });

    // 新幹線区間
    if (result.shinkansenPolylines && result.shinkansenPolylines.length > 0) {
      result.shinkansenPolylines.forEach(chain => {
        const coords = chain.map(pt => [pt[1], pt[0]]);
        if (coords.length >= 2) {
          routeFeatures.push({
            type: 'Feature',
            properties: { routeType: 'shinkansen' },
            geometry: { type: 'LineString', coordinates: coords }
          });
        }
      });
    }

    // 重複区間
    if (result.duplicatePolylines && result.duplicatePolylines.length > 0) {
      result.duplicatePolylines.forEach(chain => {
        const coords = chain.map(pt => [pt[1], pt[0]]);
        if (coords.length >= 2) {
          routeFeatures.push({
            type: 'Feature',
            properties: { routeType: 'duplicate' },
            geometry: { type: 'LineString', coordinates: coords }
          });
        }
      });
    }

    const routeSource = map.getSource('route-source');
    if (routeSource) {
      routeSource.setData({
        type: 'FeatureCollection',
        features: routeFeatures
      });
    }
    applyRouteHighlightLabelAvoidance(routeFeatures);

    // 3. 発・経由・着ピン (WebGL レイヤー route-pins-source へ登録)
    const pinFeatures = [];

    // 発駅ピン
    const deptSt = STATIONS[result.deptId];
    if (deptSt) {
      pinFeatures.push({
        type: 'Feature',
        properties: {
          pinType: 'dept',
          label: '発',
          title: deptSt.name,
          color: '#16a34a',
          radius: 13,
          stationId: result.deptId
        },
        geometry: {
          type: 'Point',
          coordinates: [deptSt.lng, deptSt.lat]
        }
      });
    }

    // 経由駅ピン
    if (result.viaIds && result.viaIds.length > 0) {
      result.viaIds.forEach((vId, idx) => {
        const vSt = STATIONS[vId];
        if (!vSt) return;
        pinFeatures.push({
          type: 'Feature',
          properties: {
            pinType: 'via',
            label: (idx + 1).toString(),
            title: `経由${idx + 1}: ${vSt.name}`,
            color: '#0284c7',
            radius: 12,
            stationId: vId
          },
          geometry: {
            type: 'Point',
            coordinates: [vSt.lng, vSt.lat]
          }
        });
      });
    }

    // 着駅ピン
    const destSt = STATIONS[result.destId];
    if (destSt) {
      pinFeatures.push({
        type: 'Feature',
        properties: {
          pinType: 'dest',
          label: '着',
          title: destSt.name,
          color: '#dc2626',
          radius: 13,
          stationId: result.destId
        },
        geometry: {
          type: 'Point',
          coordinates: [destSt.lng, destSt.lat]
        }
      });
    }

    const pinsSource = map.getSource('route-pins-source');
    if (pinsSource) {
      pinsSource.setData({
        type: 'FeatureCollection',
        features: pinFeatures
      });
    }

    // 4. 選択経路全体を画面内に自動フォーカス (FitBounds)
    if (result.geometryLatlngs.length >= 2) {
      let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
      result.geometryLatlngs.forEach(pt => {
        const lat = pt[0], lng = pt[1];
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      });
      if (minLng !== Infinity) {
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
          padding: getVisibleMapPadding(60),
          maxZoom: 13,
          duration: 800
        });
      }
    }
  }

  if (typeof maplibregl !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  if (typeof window !== 'undefined') {
    window.JR_APP = {
      fitTicketRowWidth,
      fitTicketViaWidth,
      fitValidityWidth,
      fitStopoverWidth,
      showTicketViaTooltip,
      hideTicketViaTooltip,
      getOrCreateTicketViaTooltip,
      getMarsJimonDataUri,
      getStationCompanyKey,
      getTicketIssuingCompanyKey,
      buildKanZaiMark,
      renderMarsTicket,
      buildTicketCopyText,
      buildMultiTicketCopyText,
      loadRouteFavorites,
      saveRouteFavorite,
      deleteRouteFavorite,
      loadFavoriteStation,
      saveFavoriteStation,
      clearFavoriteStation,
      getFavoriteStationObj,
      formatStationHtml,
      formatStationText,
      calcDirectShinkansenDistance,
      calcShinkansenDistance,
      getRelevantShinkansenPairs,
      getRelevantShinkansenStationList,
      determineDefaultPreset,
      isYamanoteZoneStation,
      updateShinkansenSelectors,
      clearRouteEngineUI,
      addShinkansenSegment,
      attachStationGhostOverlay,
      setStationInputValue,
      clearStationInputValue,
      swapStationInputs,
      closeStationSheet,
      snapRouteSheet,
      getRouteSheetDimensions,
      getVisibleMapPadding,
      getRouteState: () => ROUTE_STATE,
      getState: () => STATE,
      selectStation,
      getAdjacentIndex: () => adjacentIndex,
      selectLine,
      closeLineBanner,
      getStationEnName,
      getStationUiName,
      drawRouteOnMap,
      clearRouteMapLayers,
      buildSuburbanOverlayGeoJSON,
      buildCityZonesOverlayGeoJSON,
      buildZoneAreaPolygons,
      pointInGeoJSONGeometry,
      resolveLineLatLngChains,
      buildZoneAreaPolygons,
      pointInGeoJSONGeometry,
      applyZoneOverlayVisibility,
      getMap: () => map,
      getStationMarkers: () => stationMarkers,
      getLinePolylines: () => linePolylines,
      updateStationMarkerSizes,
      updateLabelsVisibility,
      updateLineLabelsVisibility,
      getZoomLayout,
      getZoomLayoutCache: () => new Map(),
      getCanShowAllCircles: () => true,
      isMajorStation,
      exportMarsTicketPng,
      syncRouteToUrl,
      restoreRouteFromUrl,
      loadRouteHistory,
      saveRouteHistory,
      setMapPickMode,
      handleMapPickStation
    };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      fitTicketRowWidth,
      fitTicketViaWidth,
      fitValidityWidth,
      fitStopoverWidth,
      getMarsJimonDataUri,
      getStationCompanyKey,
      getTicketIssuingCompanyKey,
      buildKanZaiMark,
      renderMarsTicket,
      buildTicketCopyText,
      buildMultiTicketCopyText,
      loadRouteFavorites,
      saveRouteFavorite,
      deleteRouteFavorite,
      loadFavoriteStation,
      saveFavoriteStation,
      clearFavoriteStation,
      getFavoriteStationObj,
      formatStationHtml,
      formatStationText,
      getRouteState: () => ROUTE_STATE,
      calcDirectShinkansenDistance,
      calcShinkansenDistance,
      getRelevantShinkansenPairs,
      getRelevantShinkansenStationList,
      determineDefaultPreset,
      isYamanoteZoneStation,
      buildSuburbanOverlayGeoJSON,
      buildCityZonesOverlayGeoJSON,
      buildZoneAreaPolygons,
      pointInGeoJSONGeometry,
      resolveLineLatLngChains,
      attachStationGhostOverlay,
      setStationInputValue,
      clearStationInputValue,
      swapStationInputs,
      closeStationSheet,
      snapRouteSheet,
      getRouteSheetDimensions,
      getVisibleMapPadding,
      exportMarsTicketPng,
      syncRouteToUrl,
      restoreRouteFromUrl,
      loadRouteHistory,
      saveRouteHistory,
      setMapPickMode,
      handleMapPickStation
    };
  }
})();
