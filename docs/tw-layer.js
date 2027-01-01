"use strict";
/* 台股三層權重診斷面板：L1 Regime/L2 族群/L3 觸發器分開顯示結論。
   影子診斷，不進合格判定；缺資料誠實標缺口，不填0冒充中性。 */
(function () {
  /* 全站統一 esc：只接受字串/有限數，NaN/物件/陣列不外露成 [object Object] */
  function esc(s){return (typeof s==="string"?s:typeof s==="number"&&Number.isFinite(s)?String(s):"").replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;",'\'':"&#39;"}[c];});}
  function txt(s){var t=esc(s);return t===""?"缺失":t;} /* 缺失文案，不留空白 */
  function layer(title, L){
    if(!L) return "<p class=pool-info>"+esc(title)+"：資料缺失，fail-closed 等觸發</p>";
    var votes=(Array.isArray(L.votes)?L.votes:[]).map(function(v){v=v&&typeof v==="object"?v:{};return txt(v.k)+" "+(v.v>0?"▲":v.v<0?"▼":"—")+" "+txt(v.detail);}).join("；")||"缺失";
    return "<p class=pool-info><b>"+esc(title)+"："+esc(L.verdict||"等觸發現在不做")+"</b>"
      +(typeof L.score==="number"&&Number.isFinite(L.score)?"（分數 "+esc(L.score)+"）":"（無分數，缺資料）")+"<br>"+votes
      +(L.riskPenalty?"<br>⚠ "+esc(L.riskPenalty):"")+"</p>";
  }
  function render(s){
    var el=document.getElementById("tw3layer"); if(!el) return;
    if(!s||s.version!==1){el.innerHTML="<p class=pool-info>三層權重快照缺失，fail-closed 不給結論</p>";return;}
    var trig=(Array.isArray(s.layer3Triggers)?s.layer3Triggers:[]).slice(0,10).map(function(t){
      t=t&&typeof t==="object"?t:{};
      return "<p class=pool-info>"+txt(t.code)+" "+txt(t.name)+" "+txt(t.close)
        +"｜外資連買"+txt(t.instFlow&&t.instFlow.foreignStreak)+"日 投信連買"+txt(t.instFlow&&t.instFlow.trustStreak)+"日"
        +"｜"+txt(t.note)+"｜<b>"+txt(t.verdict)+"</b></p>";}).join("");
    var errs=(Array.isArray(s.errors)?s.errors:[]).map(function(e){
      return esc(typeof e==="string"?e:(e&&(e.source||e.message))||"未知");}).filter(Boolean);
    el.innerHTML="<h3>台股三層權重（診斷/影子）</h3>"
      +layer("L1 大環境 Regime（能不能做多）",s.layer1Regime)
      +layer("L2 族群資金流（去哪裡買）",s.layer2Sector)
      +"<p class=pool-info><b>L3 個股觸發器（何時進場）</b>：外資+投信連買≥2日候選</p>"+(trig||"<p class=pool-info>無候選</p>")
      +"<p class=pool-info>"+txt(s.note)+"<br>缺口："+esc((Array.isArray(s.gaps)?s.gaps:[]).filter(function(g){return typeof g==="string";}).join("；")||"缺失")
      +(errs.length?"<br>來源錯誤："+errs.join("、"):"")+"</p>";
  }
  function load(){fetch("tw3-snapshot.json?t="+Date.now(),{cache:"no-store"}).then(function(r){return r.ok?r.json():null;}).then(render).catch(function(){render(null);});}
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail&&e.detail.file==="tw3-snapshot.json")load();});
  window.DHTwLayer={load:load,render:render}; /* selfheal 模組缺失監看用 */
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",load);else load();
})();
