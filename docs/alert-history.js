"use strict";
/* 警示歷史（2026-12-25）：診斷 only，n<30 不給%。面板已隱藏，後台記錄照跑。 */
(function () {
  function idle(fn){if(window.requestIdleCallback)requestIdleCallback(fn,{timeout:2500});else setTimeout(fn,600);}
  function esc(s){return (typeof s==="string"?s:typeof s==="number"&&Number.isFinite(s)?String(s):"").replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
  function num(v){return (typeof v==="number"&&Number.isFinite(v))?v:null;}
  function pct(v){var n=num(v);if(n==null)return "—";
    return (n>0?"+":"")+n.toFixed(2)+"%";}
  function timeZh(ms){var n=num(ms);if(n==null)return "時間缺失";
    try{return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",
      month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",
      hourCycle:"h23"}).format(new Date(n));}catch(e){return "時間缺失";}}
  function horizonTxt(h){
    if(!h||typeof h!=="object")return "—";
    var n=Number.isInteger(h.n)?h.n:0;
    if(n===0)return "結算 0";
    var s="n="+n+" 中位 "+pct(h.medianRetPct);
    if(n>=30&&num(h.usefulPct)!=null)s+=" 有用 "+h.usefulPct.toFixed(1)+"%";
    else s+=" 有用 "+(Number.isInteger(h.useful)?h.useful:0)+" 筆（n<30 不給%）";
    return s;
  }
  function render(snap){
    var el=document.getElementById("alertHistMeta");
    if(!el)return;
    if(!snap||snap.version!==1||!Array.isArray(snap.leaderboard)){
      el.innerHTML='<div class="reco-empty">警示歷史快照格式異常，不顯示假排行；背景自動重試。</div>';
      return;
    }
    var gen=num(snap.generated_at_ms);
    var stale=gen==null||Date.now()-gen>6*3600e3||gen>Date.now()+5*60e3;
    var rows=snap.leaderboard.filter(function(r){
      return r&&typeof r.zh==="string"&&r.horizons;}).map(function(r){
      return '<div class="sig-row count" style="padding:8px 12px">'
        +'<div><strong>'+esc(r.zh)+'</strong>'
        +' <span class="pool-info">推播 '+(Number.isInteger(r.total)?r.total:0)
        +' · 被擋 '+(Number.isInteger(r.blocked)?r.blocked:0)+'</span></div>'
        +'<div class="pool-info">有用定義：'+esc(r.usefulRule||"")
        +'｜1h '+esc(horizonTxt(r.horizons.h1))+'｜4h '+esc(horizonTxt(r.horizons.h4))
        +'｜24h '+esc(horizonTxt(r.horizons.h24))+'</div>'
        +'<div>結論：'+esc(r.conclusion||"累積中")+'</div></div>';
    }).join("");
    var recent=Array.isArray(snap.recent)?snap.recent.slice(0,12):[];
    var recRows=recent.filter(function(e){return e&&typeof e.symbol==="string";})
      .map(function(e){
        function o(k){var v=e.outcomes&&e.outcomes[k];
          if(!v)return "待結算";if(v.missed)return "逾窗缺失";
          return pct(v.retPct)+(v.useful?"（有用）":"（未達）");}
        return '<div class="sig-row count" style="padding:8px 12px">'
          +'<strong>'+esc(e.symbol)+'</strong> '
          +esc(e.zh||"")+(e.decision!=="pushed"?"（被擋）":"")
          +' · '+esc(timeZh(e.at))+' · '+esc(e.conclusion||"")
          +'<div class="pool-info">事後 1h '+esc(o("h1"))+'｜4h '+esc(o("h4"))
          +'｜24h '+esc(o("h24"))+'</div></div>';
      }).join("");
    el.innerHTML='<div class="pool-info count">'
      +(stale?"⚠ 快照過期或時間異常，只作背景。":"")
      +'更新 '+esc(timeZh(gen))+'（台北）· 事件 '
      +(Number.isInteger(snap.totalEvents)?snap.totalEvents:0)
      +' 筆 · '+esc(snap.rule||"")+'</div>'
      +(rows||'<div class="reco-empty">尚無警示紀錄，累積中。</div>')
      +(recRows?'<div style="padding:12px 12px 0"><strong>近期決策事件</strong></div>'+recRows:"");
  }
  function load(){
    var box=document.getElementById("alertHistMeta");
    if(!box||box.closest("[hidden]"))return; /* 面板隱藏：不抓快照，後台記錄照跑 */
    fetch("alert-history-snapshot.json",{cache:"no-store"})
      .then(function(r){if(!r.ok)throw new Error("http");return r.json();})
      .then(render)
      .catch(function(){
        var el=document.getElementById("alertHistMeta");
        if(el)el.innerHTML='<div class="reco-empty">警示歷史快照尚未產生或抓取失敗，不顯示假排行；背景自動重試。</div>';
      });
  }
  idle(load);
  window.__dhAlertHistory={render:render,horizonTxt:horizonTxt};
})();
