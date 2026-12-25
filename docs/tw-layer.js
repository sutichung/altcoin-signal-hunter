"use strict";
/* 台股三層權重診斷面板：L1 Regime/L2 族群/L3 觸發器分開顯示結論。
   影子診斷，不進合格判定；缺資料誠實標缺口，不填0冒充中性。 */
(function () {
  function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;",'\'':"&#39;"}[c];});}
  function layer(title, L){
    if(!L) return "<p class=pool-info>"+esc(title)+"：資料缺失，fail-closed 等觸發</p>";
    var votes=(L.votes||[]).map(function(v){return esc(v.k)+" "+(v.v>0?"▲":v.v<0?"▼":"—")+" "+esc(v.detail);}).join("；");
    return "<p class=pool-info><b>"+esc(title)+"："+esc(L.verdict||"等觸發現在不做")+"</b>"
      +(L.score!=null?"（分數 "+esc(L.score)+"）":"（無分數，缺資料）")+"<br>"+votes
      +(L.riskPenalty?"<br>⚠ "+esc(L.riskPenalty):"")+"</p>";
  }
  function render(s){
    var el=document.getElementById("tw3layer"); if(!el) return;
    if(!s||s.version!==1){el.innerHTML="<p class=pool-info>三層權重快照缺失，fail-closed 不給結論</p>";return;}
    var trig=(s.layer3Triggers||[]).slice(0,10).map(function(t){
      return "<p class=pool-info>"+esc(t.code)+" "+esc(t.name)+" "+esc(t.close)
        +"｜外資連買"+esc(t.instFlow&&t.instFlow.foreignStreak)+"日 投信連買"+esc(t.instFlow&&t.instFlow.trustStreak)+"日"
        +"｜"+esc(t.note)+"｜<b>"+esc(t.verdict)+"</b></p>";}).join("");
    el.innerHTML="<h3>台股三層權重（診斷/影子）</h3>"
      +layer("L1 大環境 Regime（能不能做多）",s.layer1Regime)
      +layer("L2 族群資金流（去哪裡買）",s.layer2Sector)
      +"<p class=pool-info><b>L3 個股觸發器（何時進場）</b>：外資+投信連買≥2日候選</p>"+(trig||"<p class=pool-info>無候選</p>")
      +"<p class=pool-info>"+esc(s.note||"")+"<br>缺口："+esc((s.gaps||[]).join("；"))+"</p>";
  }
  function load(){fetch("tw3-snapshot.json?t="+Date.now(),{cache:"no-store"}).then(function(r){return r.ok?r.json():null;}).then(render).catch(function(){render(null);});}
  document.addEventListener("dh-snapshot-changed",function(e){if(e.detail&&e.detail.file==="tw3-snapshot.json")load();});
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",load);else load();
})();
