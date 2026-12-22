"use strict";
/* cheng 數據獵手 自我偵測修復（後台靜默版）
   只在背景偵測與修復，不建立任何畫面元素、不跳通知、不出聲；
   紀錄只寫本機 localStorage「dh_selfheal_log」（後台查閱用，前台不顯示）。
   修復原則 fail-closed：壞訊號一律降觀察清價位、損壞快取清除、
   模組缺失背景重載、掃描/價格卡死才受控重載一次（30 分鐘內最多一次）。
   永不放寬門檻、永不把觀察升級、永不補假價位。 */
(function () {
  var LOG_KEY = "dh_selfheal_log", RELOAD_KEY = "dh_selfheal_reload_at";
  var startedAt = Date.now(), errorTimes = [], moduleTried = {}, lastProgressSig = "", lastProgressAt = Date.now();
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
      try { last = Number(sessionStorage.getItem(RELOAD_KEY) || 0); } catch (e) {}
      if (now() - last < 30 * 60 * 1000) { log("reload_suppressed", reason, false); return false; }
      try { sessionStorage.setItem(RELOAD_KEY, String(now())); } catch (e) {}
      log("reload", reason, true);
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
                (v.savedAt && v.savedAt > now() + 86400000))) {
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
    ["scanQuant", "quant.js"], ["scanTraders", "traders.js"], ["DHCalib", "calibration.js"], ["DHKnowledge", "knowledge.js"], ["__dhOnFundingScan", "liq.js"], ["__dhNotifyQualified", "push.js"]
  ];
  function checkModules() {
    var missing = MODULES.filter(function (m) { return typeof window[m[0]] === "undefined"; });
    if (!missing.length) return 0;
    var files = {};
    missing.forEach(function (m) { files[m[1]] = true; });
    Object.keys(files).forEach(function (f) {
      if (moduleTried[f]) return;
      moduleTried[f] = true;
      log("module_missing_reload", f, true);
      var s = document.createElement("script");
      s.src = f + "?heal=" + now();
      s.onerror = function () { log("module_reload_failed", f, false); };
      (document.head || document.documentElement).appendChild(s);
    });
    /* 重載後給 4 秒，仍缺核心模組才整頁受控重載 */
    setTimeout(function () {
      var still = MODULES.filter(function (m) { return typeof window[m[0]] === "undefined"; });
      if (still.length && now() - startedAt > 20000)
        guardedReload("module_still_missing:" + still.map(function (m) { return m[0]; }).join(","));
    }, 4000);
    return missing.length;
  }

  /* 4) 訊號不變量自檢：合格訊號價位形狀/方向/新鮮度任一違規 → 降觀察清價位 */
  function finitePos(v) { return typeof v === "number" && isFinite(v) && v > 0; }
  function downgrade(i, why) {
    i.status = "watch"; i.trendStart = false; i.grade = null;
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
        if (["long", "short", "buy"].indexOf(i.status) < 0) why = "未知狀態 " + i.status;
        else if (!finitePos(i.entryLow) || !finitePos(i.entryHigh) || !finitePos(i.sl) ||
                 !finitePos(i.tp1) || !finitePos(i.tp2)) why = "價位缺失或非有限數";
        else if (i.entryLow > i.entryHigh) why = "進場區間顛倒";
        else if (typeof i.score !== "number" || !isFinite(i.score)) why = "分數異常";
        else if ((i.status === "long" || i.status === "buy") &&
                 !(i.sl < i.entryLow && i.tp1 > i.entryHigh && i.tp2 > i.tp1)) why = "多方止損/止盈順序錯誤";
        else if (i.status === "short" &&
                 !(i.sl > i.entryHigh && i.tp1 < i.entryLow && i.tp2 < i.tp1)) why = "空方止損/止盈順序錯誤";
        else if (!i.analyzedAt || now() - i.analyzedAt > 10 * 60 * 1000) why = "分析逾 10 分鐘未刷新（與主掃描失效窗一致）";
        else if ((i.status === "long" && (i.mmPhaseCode === "suspected_distribution" || i.mmPhaseCode === "suspected_long_squeeze_distribution")) || (i.status === "short" && (i.mmPhaseCode === "suspected_accumulation" || i.mmPhaseCode === "suspected_short_squeeze"))) why = "莊家否決階段仍顯示合格（跨面板不一致）";
        else if (i.altcoinGuard || i.backendGuard) why = "守衛已降級仍顯示合格（跨面板不一致）";
        if (why) { downgrade(i, why); fixed++; log("signal_downgraded", m + " " + (i.sym || "?") + " " + why, true); }
      });
    });
    if (fixed && typeof window.renderCrypto === "function") {
      try { window.renderCrypto(); } catch (e) {}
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
    try { checkIdb(); } catch (e) {}
    try { report.modules = checkModules(); } catch (e) { log("check_error", "modules:" + e.message, false); }
    try { report.signals = checkSignals(); } catch (e) { log("check_error", "signals:" + e.message, false); }
    try { report.stuck = checkStuck(); } catch (e) {}
    try { report.dom = checkDom(); } catch (e) {}
    return report;
  }

  window.__dhSelfHeal = { check: check, log: readLog, version: "v1220-0835" };
  setTimeout(function () { check(); checkShell(); }, 3000);
  setInterval(check, 60000);
  setInterval(checkShell, 10 * 60 * 1000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { lastProgressAt = now(); check(); }
  });
  window.addEventListener("online", function () { log("online_recovered", "", false); checkShell(); check(); });
})();
