"use strict";
/* 安全/風險專區：市場恐懼指標＋被盜事件＋各鏈流出異常＋問題幣
   ＋大戶錢包觀測（公開標籤地址）。
   硬規則：只警告降級，永不產生合格訊號、不加分、不放寬門檻；
   極端恐懼≠買點、極端貪婪=擁擠警告；單源事件未查證不下結論；
   TVL 下滑含價格因素不等於被盜；大戶餘額為 RPC 快照、非即時
   轉帳監控，單一異動不下方向結論。 */
(function () {
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function snapTime(ts) {
    return ts ? new Date(ts).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "時間不明";
  }
  function usd(v) {
    if (v == null || !isFinite(v)) return "缺失";
    var a = Math.abs(v);
    if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(0) + "K";
    return "$" + Math.round(v);
  }
  function topConclusion(d) {
    return d.conclusion || "風險資料缺失，fail-closed 不給結論。";
  }
  function render(d) {
    var zone = document.getElementById("whaleZone");
    if (!zone || document.getElementById("riskDetails")) return;
    var genMs = Date.parse(d.generated_at || "");
    var ageH = isFinite(genMs)
      ? Math.max(0, Math.round((Date.now() - genMs) / 3600e3)) : null;
    var stale = ageH == null || ageH > 12;
    var fg = d.fear_greed;
    var html = '<details class="panel liq-panel" id="riskDetails" open>'
      + "<summary>安全/風險專區 · 恐懼指標/被盜/鏈流出 "
      + '<span class="liq-sum">快照 ' + snapTime(d.generated_at)
      + (ageH == null ? "" : "（" + ageH + " 小時前）")
      + (stale ? " · ⚠偏舊，只作背景" : "")
      + (fg ? " · 恐懼貪婪 " + fg.value : "") + "</span></summary><div>"
      + '<div class="observe-note">' + esc(topConclusion(d)) + "</div>"
      + '<p class="pool-info">' + esc(d.note || "") + "</p>";
    if (fg) {
      html += '<p class="pool-info"><b>恐懼貪婪指數 ' + esc(fg.value)
        + "（" + esc(fg.label) + "）</b> 昨日 " + esc(fg.yesterday)
        + " · 一週前 " + esc(fg.weekAgo) + " · 一月前 " + esc(fg.monthAgo)
        + "<br>" + esc(fg.conclusion) + "</p>";
    } else {
      html += '<p class="pool-info">恐懼貪婪指數來源缺失，不造假。</p>';
    }
    html += '<p class="pool-info"><b>近7天被盜事件（DefiLlama）'
      + (d.hacks_7d ? d.hacks_7d.length + " 起，合計 " + usd(d.hacks_total_usd_7d) : "來源缺失")
      + "</b></p>";
    (d.hacks_7d || []).slice(0, 10).forEach(function (h) {
      html += '<p class="pool-info">' + snapTime(h.ts) + " <b>" + esc(h.name)
        + "</b>（" + esc((h.chains || []).join("/") || "鏈不明") + "）"
        + usd(h.amountUsd) + (h.classification ? " · " + esc(h.classification) : "")
        + "<br>" + esc(h.conclusion) + "</p>";
    });
    (d.hack_news || []).slice(0, 5).forEach(function (n) {
      html += '<p class="pool-info">[新聞 ' + esc(n.verified) + " "
        + esc(n.sourceCount) + "源] " + esc(n.title)
        + "<br>" + esc(n.conclusion) + "</p>";
    });
    html += '<p class="pool-info"><b>各鏈 TVL 流出掃描（前15大鏈）</b></p>';
    (d.chain_flows || []).slice(0, 8).forEach(function (c) {
      html += '<p class="pool-info">' + (c.alert ? "⚠ " : "") + "<b>"
        + esc(c.chain) + "</b> TVL " + usd(c.tvlUsd)
        + " · 1日 " + esc(c.chg1dPct) + "% · 7日 " + esc(c.chg7dPct) + "%"
        + "<br>" + esc(c.conclusion) + "</p>";
    });
    if (d.stablecoins) html += '<p class="pool-info"><b>穩定幣供應</b> '
      + usd(d.stablecoins.supplyUsd) + " · 1日 " + esc(d.stablecoins.chg1dPct)
      + "% · 7日 " + esc(d.stablecoins.chg7dPct) + "%<br>"
      + esc(d.stablecoins.conclusion) + "</p>";
    if (d.dex) html += '<p class="pool-info"><b>DEX 量</b> 24h '
      + usd(d.dex.volume24hUsd) + " · 1日 " + esc(d.dex.change1dPct)
      + "%<br>" + esc(d.dex.conclusion) + "</p>";
    if (d.exchange_flow_proxy) html += '<p class="pool-info">'
      + esc(d.exchange_flow_proxy.note) + "<br>"
      + (d.exchange_flow_proxy.assets || []).map(function (a) {
          return a.ccy + " 現貨主動買賣比 " + a.spotRatio24h
            + " / 合約 " + a.swapRatio24h;
        }).join("；") + "</p>";
    html += '<p class="pool-info"><b>可能有問題的幣（'
      + (d.problem_coins ? d.problem_coins.length : "缺失") + " 檔）</b></p>";
    (d.problem_coins || []).slice(0, 12).forEach(function (c) {
      html += '<p class="pool-info"><b>' + esc(c.symbol) + "</b> "
        + esc(c.level) + "：" + esc((c.reasons || []).join("；"))
        + "<br>" + esc(c.conclusion) + "</p>";
    });
    var failed = Object.entries(d.sources || {})
      .filter(function (e) { return e[1] !== "ok"; });
    if (failed.length) html += '<p class="pool-info">未接通來源（誠實標缺失）：'
      + esc(failed.map(function (e) { return e[0] + " " + e[1]; }).join("、"))
      + "</p>";
    html += "</div></details>";
    zone.innerHTML = html;
    /* 大戶錢包獨立專區（2026-12-23 使用者要求，不要埋在風險面板裡） */
    if (!document.getElementById("whaleDetails")) {
      var whales = d.whales || [];
      var anomalies = whales.filter(function (w) { return w.anomaly; });
      var whtml = '<details class="panel liq-panel" id="whaleDetails" open>'
        + "<summary>大戶錢包觀測專區 "
        + '<span class="liq-sum">觀測 ' + whales.length + " 地址 · "
        + (anomalies.length ? "⚠ " + anomalies.length + " 個異常異動" : "無異常異動")
        + " · 快照 " + snapTime(d.generated_at)
        + (stale ? " · ⚠偏舊" : "") + "</span></summary><div>"
        + '<div class="observe-note">'
        + (anomalies.length
            ? "結論：有異常異動（" + esc(anomalies.map(function (w) { return w.label; }).join("、"))
              + "），交易所大額淨流入=潛在賣壓警告不追多；單一異動不下方向結論，等主訊號判定。"
            : "結論：目前無異常異動，大戶錢包平靜，不作方向依據，等主訊號判定。")
        + "</div>"
        + '<p class="pool-info">' + esc(d.whales_note || "公開標籤地址，Ethereum 主網。")
        + "<br>餘額為 RPC 快照＋近約4小時大額穩定幣轉帳掃描，非即時轉帳監控。</p>";
      if (!whales.length) whtml += '<p class="pool-info">觀測清單缺失，不造假。</p>';
      whales.forEach(function (w) {
        whtml += '<p class="pool-info">' + (w.anomaly ? "⚠ 異常 " : "") + "<b>"
          + esc(w.label) + "</b> " + esc(String(w.address).slice(0, 8)) + "…"
          + esc(String(w.address).slice(-4))
          + " · 穩定幣 " + usd(w.stableUsd)
          + " · ETH " + (w.ethBalance == null ? "缺失" : Number(w.ethBalance).toFixed(2))
          + (w.stableChgPctVsPrev != null
              ? " · 較上輪 " + esc(w.stableChgPctVsPrev) + "%" : "")
          + " · 近4h大額淨流 " + usd((w.bigInUsd4h || 0) - (w.bigOutUsd4h || 0))
          + "<br>來源：" + esc(w.source) + "；" + esc(w.conclusion) + "</p>";
      });
      whtml += "</div></details>";
      var riskEl = document.getElementById("riskDetails");
      if (riskEl) riskEl.insertAdjacentHTML("beforebegin", whtml);
      var navCount = document.getElementById("navWhaleCount");
      if (navCount) navCount.textContent = anomalies.length ? "⚠" + anomalies.length : whales.length;
    }
  }
  window.DHRisk = { _topConclusion: topConclusion };
  fetch("risk-snapshot.json?t=" + Date.now(), { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(render).catch(function () { /* 快照未上線不顯示，不造假 */ });
})();
