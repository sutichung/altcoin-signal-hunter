"use strict";
/* cheng 數據獵手 自我偵測修復（後台靜默版）
   背景偵測與修復，不跳通知、不出聲、不佔主畫面；
   紀錄寫本機 localStorage「dh_selfheal_log」，只在使用者主動開啟
   右上角「系統診斷」時顯示摘要（可觀測性：修了什麼/還沒修好要看得到，
   且不把「未偵測到異常」說成全系統健康）。
   修復原則 fail-closed：壞訊號一律降觀察清價位、損壞快取清除、
   模組缺失背景重載、掃描/價格卡死才受控重載一次（30 分鐘內最多一次）。
   永不放寬門檻、永不把觀察升級、永不補假價位。 */
(function () {
  var LOG_KEY = "dh_selfheal_log", RELOAD_KEY = "dh_selfheal_reload_at";
  var startedAt = Date.now(), errorTimes = [], moduleTried = {}, lastProgressSig = "", lastProgressAt = Date.now();
  var lastReport = null, lastCheckAt = 0;
  var TRANSIENT = /fetch|network|429|timeout|timed out|abort|cors|load failed|failed to fetch|net::|websocket|socket/i;

  function now() { return Date.now(); }
  function log(type, detail, repaired) {
    try {
      var arr = [];
      try { arr = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); if (!Array.isArray(arr)) arr = []; } catch (e) { arr = []; }
      arr.push({ t: now(), type: type, detail: String(detail || "").slice(0, 240), repaired: !!repaired });
      if (arr.length > 50) arr = arr.slice(-50);
      localStorage.setItem(LOG_KEY, JSON.stringify(arr));
    } catch (e) { /* 儲存本身壞掉時靜默，不影響主系統 */ }
  }
  function readLog() {
    try { var a = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }

  /* 受控重載：修復最後手段，30 分鐘最多一次，防重載迴圈 */
  function guardedReload(reason) {
    try {
      var last = 0;
      try {
        var rawLast = sessionStorage.getItem(RELOAD_KEY);
        last = typeof rawLast === "string" && /^\d+(\.\d+)?$/.test(rawLast)
          ? Number(rawLast) : 0;
        if (!Number.isFinite(last) || last <= 0 || last > now() + 60000) last = 0;
      } catch (e) {}
      if (last && now() - last < 30 * 60 * 1000) { log("reload_suppressed", reason, false); return false; }
      try { sessionStorage.setItem(RELOAD_KEY, String(now())); } catch (e) {}
      log("reload", reason, false); /* 重載完成前不宣稱已修復 */
      var jobs = [];
      if (window.caches && caches.keys) jobs.push(caches.keys().then(function (ks) {
        return Promise.all(ks.filter(function (k) { return k.indexOf("dh-shell-") === 0; })
          .map(function (k) { return caches.delete(k); }));
      }).catch(function () {}));
      if ("serviceWorker" in navigator) jobs.push(navigator.serviceWorker.getRegistration()
        .then(function (r) { return r ? r.update() : null; }).catch(function () {}));
      Promise.all(jobs).then(function () { location.reload(); }, function () { location.reload(); });
      return true;
    } catch (e) { return false; }
  }

  /* 1) 全域錯誤偵測：網路類暫時錯誤只記錄；程式錯誤短時間連發才修復 */
  function onError(msg) {
    var m = String(msg || "");
    if (!m || TRANSIENT.test(m)) return;
    var t = now();
    errorTimes = errorTimes.filter(function (x) { return t - x < 60000; });
    errorTimes.push(t);
    log("js_error", m, false);
    if (errorTimes.length >= 3 && t - startedAt > 15000) {
      errorTimes = [];
      guardedReload("js_error_burst:" + m.slice(0, 80));
    }
  }
  window.addEventListener("error", function (e) {
    if (e && e.target && e.target !== window && e.target.tagName === "SCRIPT") {
      log("script_load_error", e.target.src || "", false);
      return;
    }
    onError(e && (e.message || (e.error && e.error.message)));
  }, true);
  window.addEventListener("unhandledrejection", function (e) {
    onError(e && e.reason && (e.reason.message || e.reason));
  });

  /* 2) 損壞的本機快取/設定清除（JSON 壞掉或形狀不對就移除，讓主系統重建） */
  var JSON_KEYS = ["dh_boards_cache", "dh-analysis-open", "dh_last_signal", "dh_update_try",
    "dh_btc_regime", "dh_funding_zones", "dh_notified", "dh_watch_dirs", "dh-trending", "dh_push_sub"];
  function checkStorage() {
    var fixed = 0;
    JSON_KEYS.forEach(function (k) {
      var v = null;
      try { v = localStorage.getItem(k); } catch (e) { return; }
      if (v == null) return;
      try {
        var parsed = JSON.parse(v);
        if (k === "dh_boards_cache" && (!parsed || typeof parsed !== "object" || !parsed.boards))
          throw new Error("bad_shape");
        if (k === "dh-analysis-open" && !Array.isArray(parsed)) throw new Error("bad_shape");
      } catch (e) {
        try { localStorage.removeItem(k); fixed++; log("storage_corrupt_removed", k, true); } catch (e2) {}
      }
    });
    /* 儲存空間探測：滿了先清可重建的大快取，不動使用者設定 */
    try {
      localStorage.setItem("dh_selfheal_probe", "1");
      localStorage.removeItem("dh_selfheal_probe");
    } catch (e) {
      try { localStorage.removeItem("dh_boards_cache"); log("storage_quota_pruned", "dh_boards_cache", true); fixed++; } catch (e2) {}
    }
    return fixed;
  }

  /* IndexedDB 掃描快取形狀檢查：壞掉只刪 boards 一筆，不刪整個資料庫 */
  function checkIdb() {
    if (!window.indexedDB) return;
    try {
      var req = indexedDB.open("dh-cache", 1);
      req.onerror = function () { log("idb_open_error", "", false); };
      req.onsuccess = function () {
        var db = req.result;
        try {
          if (!db.objectStoreNames.contains("kv")) { db.close(); return; }
          var tx = db.transaction("kv", "readwrite"), store = tx.objectStore("kv");
          var get = store.get("boards");
          get.onsuccess = function () {
            var v = get.result;
            if (v != null && (typeof v !== "object" || !v.boards ||
                (typeof v.savedAt === "number" && v.savedAt > now() + 60000) /* 未來容忍與全站一致60秒，舊版1天會留壞快取排序勝出 */)) {
              store.delete("boards");
              log("idb_corrupt_removed", "boards", true);
            }
            db.close();
          };
          get.onerror = function () { db.close(); };
        } catch (e) { try { db.close(); } catch (e2) {} }
      };
    } catch (e) {}
  }

  /* 3) 模組缺失：背景重載該模組一次，仍缺失才受控重載整頁 */
  var MODULES = [
    ["DHNews", "news.js"], ["scanUs", "us-cfd.js"], ["scanCfd", "us-cfd.js"],
    ["scanQuant", "quant.js"], ["scanTraders", "traders.js"], ["DHCalib", "calibration.js"], ["DHKnowledge", "knowledge.js"], ["__dhOnFundingScan", "liq.js"], ["__dhNotifyQualified", "push.js"],
    /* 面板模組也要監看：script 載入失敗/throw 時面板骨架會永久轉圈，
       背景重載該檔即可，不拖垮其他分頁（整頁重載只限下方核心模組） */
    ["DHPump", "pump.js"], ["DHGaps", "gaps.js"], ["DHContext", "context.js"],
    ["DHForums", "forums.js"], ["DHRisk", "risk.js"], ["DHAltcoin", "altcoin.js"],
    ["DHModels", "models.js"], ["DHCongress", "congress.js"], ["DHResearch", "research.js"],
    ["DHFutures", "futures.js"], ["DHInsights", "insights.js"], ["DHAgents", "agents.js"],
    ["DHSnap10s", "refresh10s.js"], ["DHTwLayer", "tw-layer.js"],
    ["__dhAlertHistory", "alert-history.js"]
  ];
  var CORE_MODULES = { DHNews: 1, scanUs: 1, scanCfd: 1, scanQuant: 1, scanTraders: 1,
    DHCalib: 1, DHKnowledge: 1, __dhOnFundingScan: 1, __dhNotifyQualified: 1 };
  function checkModules() {
    var missing = MODULES.filter(function (m) { return typeof window[m[0]] === "undefined"; });
    if (!missing.length) return 0;
    var files = {};
    missing.forEach(function (m) { files[m[1]] = true; });
    Object.keys(files).forEach(function (f) {
      if (moduleTried[f] && now() - moduleTried[f] < 5 * 60000) return; /* 暫時失敗5分鐘後可再試，不一次定生死 */
      moduleTried[f] = now();
      log("module_missing_reload", f, false); /* 只是嘗試重載，成功與否看 onload 後全域是否回來 */
      var s = document.createElement("script");
      s.src = f + "?heal=" + now();
      s.onload = function () {
        var back = MODULES.some(function (m) {
          return m[1] === f && typeof window[m[0]] !== "undefined"; });
        log(back ? "module_reloaded" : "module_reload_no_global", f, back);
        renderDiag();
      };
      s.onerror = function () { log("module_reload_failed", f, false); renderDiag(); };
      (document.head || document.documentElement).appendChild(s);
    });
    /* 重載後給 4 秒，仍缺核心模組才整頁受控重載 */
    setTimeout(function () {
      var still = MODULES.filter(function (m) {
        return CORE_MODULES[m[0]] && typeof window[m[0]] === "undefined"; });
      if (still.length && now() - startedAt > 20000)
        guardedReload("module_still_missing:" + still.map(function (m) { return m[0]; }).join(","));
    }, 4000);
    return missing.length;
  }

  /* 4) 訊號不變量自檢：合格訊號價位形狀/方向/新鮮度任一違規 → 降觀察清價位 */
  function finitePos(v) { return typeof v === "number" && Number.isFinite(v) && v > 0; }
  function finiteNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function downgrade(i, why) {
    i.status = "watch"; i.trendStart = false; i.grade = null;
    if (i.verdict != null) { /* 降級清 verdict：改寫非 qualified，不留假合格 */
      if (typeof i.verdict === "object" && !Array.isArray(i.verdict)) {
        i.verdict.state = "no"; i.verdict.direction = null; i.verdict.validUntilMs = null;
        if (!Array.isArray(i.verdict.blockers)) i.verdict.blockers = [];
        if (i.verdict.blockers.indexOf("frontend_downgrade") < 0)
          i.verdict.blockers = i.verdict.blockers.concat(["frontend_downgrade"]).slice(0, 30);
      } else i.verdict = { state: "no", direction: null, candidateDirection: null,
        score: null, threshold: null, blockers: ["frontend_downgrade"],
        validUntilMs: null, decidedAtMs: null, layer: "frontend-downgrade" };
    }
    i.entryLow = i.entryHigh = i.sl = i.tp1 = i.tp2 = null; i.invalidation = null;
    i.watchReason = "自我偵測修復：訊號資料異常（" + why + "），已降觀察不用異常價位，等即時重掃達門檻才給新價位。";
    i.missing = ["等背景重掃 " + (i.sym || "") + " 完成"];
  }
  function checkSignals() {
    var st = window.state;
    if (!st || !st.boards) return 0;
    var fixed = 0;
    ["spot", "perp"].forEach(function (m) {
      var b = st.boards[m];
      if (!b || !Array.isArray(b.items)) return;
      b.items.forEach(function (i) {
        if (!i || i.status === "watch") return;
        var why = null;
        if (["long", "short"].indexOf(i.status) < 0) why = "未知或非加密狀態 " + i.status;
        /* 單一判定 verdict：存在時以 verdict 為準（validUntilMs 效期，
           不再 analyzedAt 10 分鐘重判）；其餘價位/costR 檢查照跑嚴者勝 */
        else if (i.verdict != null && (typeof i.verdict !== "object" || Array.isArray(i.verdict)
                 || i.verdict.state !== "qualified" || i.verdict.direction !== i.status
                 || !Array.isArray(i.verdict.blockers) || i.verdict.blockers.length
                 || !finiteNum(i.verdict.validUntilMs) || i.verdict.validUntilMs <= now()
                 || i.verdict.validUntilMs > now() + 3600000
                 || !finiteNum(i.verdict.decidedAtMs) || i.verdict.decidedAtMs <= 0
                 || i.verdict.decidedAtMs > now() + 60000
                 || i.verdict.validUntilMs - i.verdict.decidedAtMs > 1800000
                 || !finiteNum(i.verdict.score) || Math.abs(i.verdict.score) > 100
                 || !finiteNum(i.verdict.threshold) || i.verdict.threshold < 35
                 || i.verdict.threshold > 100
                 || (i.status === "long" && i.verdict.score < i.verdict.threshold)
                 || (i.status === "short" && i.verdict.score > -i.verdict.threshold)))
          why = "單一判定 verdict 非合格/過效期/方向或 blockers 不一致";
        else if (!finitePos(i.price)) why = "現價缺失或非有限數";
        else if (!finitePos(i.entryLow) || !finitePos(i.entryHigh) || !finitePos(i.sl) ||
                 !finitePos(i.tp1) || !finitePos(i.tp2)) why = "價位缺失或非有限數";
        else if (i.entryLow > i.entryHigh) why = "進場區間顛倒";
        else if (!finiteNum(i.score) || Math.abs(i.score) > 100) why = "分數異常";
        /* 高波動地板與 publish_snapshot 同口徑：volatile 時 baseThreshold
           （缺失退 threshold）須 ≥55、costR/maxCostR 須 ≤0.10 */
        else if (!finiteNum(i.threshold) || i.threshold < 35 || i.threshold > 100 ||
                 (i.volatile === true &&
                  (finiteNum(i.baseThreshold) ? i.baseThreshold : i.threshold) < 55))
          why = "合格門檻缺失或異常";
        else if ((i.status === "long" && (i.dir !== 1 || i.score < i.threshold)) ||
                 (i.status === "short" && (i.dir !== -1 || i.score > -i.threshold)))
          why = "方向/分數未達門檻";
        else if (!finiteNum(i.costR) || i.costR <= 0 ||
                 i.costR > (i.volatile === true ? 0.10 : 0.15) ||
                 (i.maxCostR != null && (!finiteNum(i.maxCostR) || i.maxCostR <= 0 ||
                  i.maxCostR > (i.volatile === true ? 0.10 : 0.15) ||
                  i.costR > i.maxCostR)))
          why = "成本比缺失或異常";
        else if (i.status === "long" &&
                 !(i.sl < i.entryLow && i.tp1 > i.entryHigh && i.tp2 > i.tp1)) why = "多方止損/止盈順序錯誤";
        else if (i.status === "short" &&
                 !(i.sl > i.entryHigh && i.tp1 < i.entryLow && i.tp2 < i.tp1)) why = "空方止損/止盈順序錯誤";
        else if (i.verdict == null && (!finitePos(i.analyzedAt) || i.analyzedAt > now() + 60000 ||
                 now() - i.analyzedAt > 10 * 60 * 1000))
          why = "分析時間異常或逾 10 分鐘未更新";
        else if ((i.status === "long" && (i.mmPhaseCode === "suspected_distribution" || i.mmPhaseCode === "suspected_long_squeeze_distribution")) || (i.status === "short" && (i.mmPhaseCode === "suspected_accumulation" || i.mmPhaseCode === "suspected_short_squeeze"))) why = "莊家否決階段仍顯示合格（跨面板不一致）";
        else if (i.altcoinGuard || i.backendGuard || i.tradeGate) why = "守衛已降級仍顯示合格（跨面板不一致）";
        else if ((Array.isArray(i.conflicts) && i.conflicts.length) || i.watchReason)
          why = "證據衝突/watchReason 與合格並存（跨面板不一致）";
        else if (i.market === "spot" && i.status === "short") why = "現貨做空合格（現貨只給買點）";
        else if (Array.isArray(i.tradeExchanges) && !i.tradeExchanges.length)
          why = "非四家可交易仍顯示合格（跨面板不一致）";
        else if (i.price < i.entryLow - 0.5 * Math.abs((i.entryLow + i.entryHigh) / 2 - i.sl) ||
                 i.price > i.entryHigh + 0.5 * Math.abs((i.entryLow + i.entryHigh) / 2 - i.sl))
          why = "現價已離開進場區間逾 0.5R（追價/結構已變）";
        if (why) { downgrade(i, why); fixed++; log("signal_downgraded", m + " " + (i.sym || "?") + " " + why, true); }
      });
    });
    if (fixed && typeof window.renderCrypto === "function") {
      try { window.renderCrypto(); }
      catch (e) { log("check_error", "renderCrypto:" + (e && e.message || e), false); }
    }
    return fixed;
  }

  /* 5) 掃描/價格卡死看門狗：畫面可見、未暫停、進度與價格都長時間不動才重載 */
  function checkStuck() {
    var st = window.state;
    if (!st || document.hidden || st.paused) { lastProgressAt = now(); return 0; }
    var sig = ["spot", "perp"].map(function (m) {
      var p = st.progress && st.progress[m];
      return p ? (p.cycle + ":" + p.done + "/" + p.total + ":" + (p.scanning ? 1 : 0)) : "-";
    }).join("|") + "|" + (st.priceAt || 0);
    if (sig !== lastProgressSig) { lastProgressSig = sig; lastProgressAt = now(); return 0; }
    var stuckMs = now() - lastProgressAt;
    var priceStale = !st.priceAt || now() - st.priceAt > 5 * 60 * 1000;
    if (stuckMs > 4 * 60 * 1000 && priceStale && now() - startedAt > 5 * 60 * 1000) {
      log("scan_stuck", "progress+price unchanged " + Math.round(stuckMs / 1000) + "s", false);
      lastProgressAt = now();
      guardedReload("scan_stuck");
      return 1;
    }
    return 0;
  }

  /* 6) 舊版殼層快取清除 + Service Worker 背景更新檢查 */
  function checkShell() {
    var verEl = document.querySelector(".ver");
    var ver = verEl ? verEl.textContent.trim() : "";
    if (window.caches && caches.keys && ver) {
      caches.keys().then(function (ks) {
        ks.filter(function (k) { return k.indexOf("dh-shell-") === 0 && k !== "dh-shell-" + ver; })
          .forEach(function (k) {
            caches.delete(k).then(function () { log("old_shell_cache_removed", k, true); });
          });
      }).catch(function () {});
    }
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.getRegistration()
        .then(function (r) { if (r) return r.update(); })
        .catch(function () {});
    }
  }

  /* 7) 關鍵 DOM 缺失（主畫面骨架壞掉）才受控重載；一般缺失只記錄 */
  function checkDom() {
    var critical = ["progressLines", "recoPanel", "liveLine"];
    var missing = critical.filter(function (id) { return !document.getElementById(id); });
    if (missing.length && now() - startedAt > 15000) {
      log("dom_critical_missing", missing.join(","), false);
      guardedReload("dom_critical_missing:" + missing.join(","));
      return missing.length;
    }
    return 0;
  }

  function check() {
    var report = { at: now(), storage: 0, modules: 0, signals: 0, stuck: 0, dom: 0 };
    try { report.storage = checkStorage(); } catch (e) { log("check_error", "storage:" + e.message, false); }
    try { checkIdb(); } catch (e) { log("check_error", "idb:" + (e && e.message || e), false); }
    try { report.modules = checkModules(); } catch (e) { log("check_error", "modules:" + e.message, false); }
    try { report.signals = checkSignals(); } catch (e) { log("check_error", "signals:" + e.message, false); }
    try { report.stuck = checkStuck(); } catch (e) { log("check_error", "stuck:" + (e && e.message || e), false); }
    try { report.dom = checkDom(); } catch (e) { log("check_error", "dom:" + (e && e.message || e), false); }
    lastReport = report; lastCheckAt = report.at;
    renderDiag();
    return report;
  }

  /* 健康摘要：只陳述本機自我檢查看到的事實，不宣稱後台/交易所/資料健康。
     未修復事件（近 60 分鐘）或模組仍缺失 -> 警示；有修復紀錄 -> 列出；
     都沒有 -> 明說只是未偵測到異常。 */
  var UNRESOLVED = { js_error: 1, script_load_error: 1, module_reload_failed: 1,
    module_reload_no_global: 1, dom_critical_missing: 1, scan_stuck: 1,
    check_error: 1, idb_open_error: 1, reload_suppressed: 1 };
  function health() {
    var t = now(), entries = readLog().filter(function (e) {
      return e && typeof e.t === "number" && Number.isFinite(e.t) && e.t <= t + 60000; });
    var recent = entries.filter(function (e) { return t - e.t <= 24 * 3600e3; });
    var unresolved = recent.filter(function (e) {
      return UNRESOLVED[e.type] && t - e.t <= 60 * 60000; });
    var missing = MODULES.filter(function (m) {
      return typeof window[m[0]] === "undefined"; }).map(function (m) { return m[1]; });
    missing = missing.filter(function (f, i) { return missing.indexOf(f) === i; });
    return { at: t, lastCheckAt: lastCheckAt, lastReport: lastReport,
      missingModules: missing, unresolved60m: unresolved.length,
      repaired24h: recent.filter(function (e) { return e.repaired; }).length,
      events24h: recent.length,
      status: (missing.length || unresolved.length) ? "warn"
        : recent.length ? "events" : "quiet",
      recent: recent.slice(-5).reverse() };
  }
  var TYPE_ZH = { js_error: "程式錯誤", script_load_error: "模組載入失敗",
    module_missing_reload: "模組缺失，已嘗試背景重載", module_reloaded: "模組重載成功",
    module_reload_failed: "模組重載失敗", module_reload_no_global: "模組重載後仍缺失",
    signal_downgraded: "異常訊號已降觀察清價位", storage_corrupt_removed: "損壞本機快取已清除",
    storage_quota_pruned: "儲存空間滿，已清可重建快取", idb_corrupt_removed: "損壞掃描快取已清除",
    idb_open_error: "本機資料庫開啟失敗", old_shell_cache_removed: "舊版殼層快取已清除",
    reload: "受控重載整頁", reload_suppressed: "重載被防迴圈擋下", scan_stuck: "掃描/價格卡死",
    dom_critical_missing: "主畫面關鍵元素缺失", check_error: "自我檢查本身出錯",
    online_recovered: "連線恢復" };
  function escHtml(v) {
    return (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "")
      .replace(/\?[^\s]*/g, "") /* 去 query，不顯示可能夾帶的參數 */
      .replace(/[A-Za-z0-9_-]{32,}/g, "…") /* 長字串不原樣顯示 */
      .replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function renderDiag() {
    try {
      var slot = document.getElementById("diagSlot");
      if (!slot || typeof document.createElement !== "function") return;
      var el = document.getElementById("dhSelfHealHealth");
      if (!el) {
        if (typeof slot.appendChild !== "function") return;
        el = document.createElement("section");
        el.id = "dhSelfHealHealth";
        el.className = "panel count";
        el.setAttribute("aria-labelledby", "dhSelfHealTitle");
        slot.appendChild(el);
      }
      var h = health();
      /* 狀態用文字講明（有異常未修復/已修復件數/未偵測到異常），
         ⚠ 只是裝飾不靠它傳意；此區不設 live region：每 60 秒背景檢查
         重繪會讓讀屏反覆播報，診斷是使用者主動開啟來看的。 */
      var head = h.status === "warn"
        ? '<span aria-hidden="true">⚠</span> 自我偵測：有異常未修復' 
          + (h.missingModules.length ? "（模組仍缺失：" + escHtml(h.missingModules.join("、")) + "）" : "")
          + (h.unresolved60m ? "（近 60 分鐘未修復事件 " + h.unresolved60m + " 件）" : "")
        : h.status === "events"
          ? "自我偵測：近 24 小時事件 " + h.events24h + " 件、已修復 " + h.repaired24h + " 件"
          : "自我偵測：近 24 小時未偵測到異常（僅本機檢查，不代表後台快照或交易所正常）";
      var rows = h.recent.map(function (e) {
        var when = new Date(e.t).toLocaleTimeString("zh-TW",
          { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23",
            hour: "2-digit", minute: "2-digit" });
        return "<li>" + escHtml(when) + " " + escHtml(TYPE_ZH[e.type] || e.type)
          + (e.detail ? "：" + escHtml(String(e.detail).slice(0, 120)) : "")
          + "（" + (e.repaired ? "已修復" : "未修復/嘗試中") + "）</li>";
      }).join("");
      el.innerHTML = '<h4 id="dhSelfHealTitle" style="margin:0">自我偵測修復</h4>'
        + '<p class="pool-info">' + head + "。最後檢查："
        + (h.lastCheckAt ? escHtml(new Date(h.lastCheckAt).toLocaleTimeString("zh-TW",
            { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23",
              hour: "2-digit", minute: "2-digit", second: "2-digit" })) + "（UTC+8）"
          : "尚未完成首次檢查")
        + "。紀錄只存本機，不上傳。</p>"
        + (rows ? '<ul class="pool-info" style="padding-left:18px">' + rows + "</ul>"
          : '<p class="pool-info">尚無修復紀錄。</p>');
    } catch (e) { /* 診斷顯示壞掉不影響主系統與修復本身 */ }
  }
  window.__dhSelfHeal = { check: check, log: readLog, health: health,
    _renderDiag: renderDiag, version: "v0101-1539" };
  var diagBtn = document.getElementById("diagBtn");
  if (diagBtn && diagBtn.addEventListener)
    diagBtn.addEventListener("click", function () { setTimeout(renderDiag, 0); });
  setTimeout(function () { check(); checkShell(); }, 3000);
  setInterval(function () { if (!document.hidden) check(); }, 60000);
  setInterval(function () { if (!document.hidden) checkShell(); }, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { lastProgressAt = now(); check(); }
  });
  window.addEventListener("online", function () { log("online_recovered", "", false); checkShell(); check(); });
})();
