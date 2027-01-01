"use strict";
/* 快照每10秒檢查（2026-12-25使用者要求）：前景每10秒以ETag重新驗證全部
   快照JSON（no-cache，沒變回304不下載）；內容變了才發dh-snapshot-changed，
   各面板只重抓自己那份，沒變不重繪、不打斷捲動/展開、不重載整頁。
   後台掃描節奏不變（全市場無法10秒一輪）：保證發布後10秒內畫面跟上。
   隱藏暫停、回前景立即檢查。alert-history面板已隱藏不抓。 */
(function () {
  var FILES = ["scan-snapshot.json","news-snapshot.json","forums-snapshot.json",
    "altcoin-context.json","calibration-snapshot.json","congress-snapshot.json",
    "options-snapshot.json","flow-snapshot.json","futures-snapshot.json",
    "gaps-snapshot.json","tw3-snapshot.json","knowledge-snapshot.json","agents-snapshot.json",
    "ensemble-snapshot.json","pump-snapshot.json","risk-snapshot.json","traders-snapshot.json"]; /* universe-snapshot 無消費者，不抓 */
  var hashes = {}, checking = false, lastCheckAt = 0, nextAt = Date.now() + 3000, scanDataAt = 0;
  function hash(s) { var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h * 0x01000193) >>> 0; }
    return h + ":" + s.length; }
  function taipei(ts) { try { return new Date(ts).toLocaleTimeString("zh-TW",
    { timeZone: "Asia/Taipei", hour12: false, hourCycle: "h23",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }); } catch (e) { return "--:--:--"; } }
  function status() {
    var el = document.getElementById("snap10sLine"), ll = document.getElementById("liveLine");
    if (!el && ll && ll.parentNode) { el = document.createElement("div"); el.id = "snap10sLine";
      el.className = "live-line"; ll.parentNode.insertBefore(el, ll.nextSibling); }
    if (!el) return;
    el.textContent = document.hidden ? "快照10秒檢查已暫停（背景），回前景立即更新"
      : "快照每10秒檢查" + (scanDataAt ? " · 掃描資料 " + taipei(scanDataAt) : "")
        + (lastCheckAt ? " · 上次檢查 " + taipei(lastCheckAt) : " · 檢查中…")
        + (checking ? " · 更新中…" : " · 下次 " + Math.max(0, Math.ceil((nextAt - Date.now()) / 1000)) + "秒");
  }
  function one(file) {
    return fetch(file, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) return;
      return r.text().then(function (t) {
        var h = hash(t), prev = hashes[file]; hashes[file] = h;
        if (file === "scan-snapshot.json") { try { var j = JSON.parse(t);
          if (j && (j.scannedAt || j.savedAt) > 0) scanDataAt = j.scannedAt || j.savedAt; } catch (e) {} }
        if (prev !== undefined && prev !== h) try {
          document.dispatchEvent(new CustomEvent("dh-snapshot-changed", { detail: { file: file } }));
        } catch (e) {}
      });
    }).catch(function () {}); /* 單份失敗下輪再試，不清舊畫面 */
  }
  function check() {
    if (checking || document.hidden) return Promise.resolve();
    checking = true; status();
    var q = FILES.slice(), jobs = [];
    function worker() { var f = q.shift(); return f ? one(f).then(worker) : Promise.resolve(); }
    for (var i = 0; i < 6; i++) jobs.push(worker()); /* 有界並行6 */
    return Promise.all(jobs).then(function () {
      checking = false; lastCheckAt = Date.now(); nextAt = lastCheckAt + 10000; status(); });
  }
  if (typeof setInterval === "function") setInterval(function () {
    if (document.hidden) return;
    if (Date.now() >= nextAt) check(); else status();
  }, 1000);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) status(); else { nextAt = 0; check(); } });
  if (window.addEventListener) window.addEventListener("online", function () { nextAt = 0; check(); });
  status();
  window.DHSnap10s = { _check: check, _files: FILES, _state: function () {
    return { lastCheckAt: lastCheckAt, nextAt: nextAt, scanDataAt: scanDataAt,
             known: Object.keys(hashes).length }; } };
})();
