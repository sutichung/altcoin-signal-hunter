"use strict";
/* 美股專區 + CFD 分析預測專區
   資料：TradingView 公開 scanner（瀏覽器直連）。
   誠實標示：美股報價可能延遲約 15 分鐘；CFD/外匯為指示性報價，非交易所即時成交價；
   休市時顯示最後收盤。評分只用公開指標證據，缺資料 fail-closed 不給價位。 */
(function(){
var COLS=["name","description","close","change","high","low","volume","RSI","RSI|240",
"EMA20","EMA50","EMA200","MACD.macd","MACD.signal","ADX","ATR","Stoch.K","BB.upper","BB.lower",
"Recommend.All","Recommend.All|240","Recommend.All|1W","Perf.W","Perf.1M",
"price_52_week_high","price_52_week_low","relative_volume_10d_calc","gap","market_cap_basic"];
var CFD_LIST=[
 {m:"cfd",s:"SP:SPX",zh:"S&P 500 指數"},{m:"cfd",s:"DJ:DJI",zh:"道瓊工業指數"},
 {m:"america",s:"NASDAQ:QQQ",zh:"那斯達克100（QQQ）"},{m:"cfd",s:"TVC:DEU40",zh:"德國 DAX"},
 {m:"cfd",s:"TVC:VIX",zh:"VIX 恐慌指數"},{m:"cfd",s:"TVC:DXY",zh:"美元指數"},
 {m:"cfd",s:"TVC:GOLD",zh:"黃金"},{m:"cfd",s:"TVC:SILVER",zh:"白銀"},
 {m:"cfd",s:"TVC:USOIL",zh:"WTI 原油"},{m:"cfd",s:"TVC:UKOIL",zh:"布蘭特原油"},
 {m:"forex",s:"FX:EURUSD",zh:"歐元/美元"},{m:"forex",s:"FX:GBPUSD",zh:"英鎊/美元"},
 {m:"forex",s:"FX:USDJPY",zh:"美元/日圓"},{m:"forex",s:"FX:AUDUSD",zh:"澳幣/美元"},
 {m:"forex",s:"FX:USDCAD",zh:"美元/加幣"},{m:"forex",s:"FX:USDCHF",zh:"美元/瑞郎"},
 {m:"forex",s:"FX:NZDUSD",zh:"紐幣/美元"},{m:"forex",s:"FX:USDCNH",zh:"美元/離岸人民幣"}];
var store={us:{items:null,at:0,loading:false,filter:"all",search:"",page:0},
           cfd:{items:null,at:0,loading:false,filter:"all",search:"",page:0}};
var PAGE=12;
function el(id){return document.getElementById(id);}
function num(v){return (typeof v==="number"&&Number.isFinite(v))?v:null;}
function pos(v){var n=num(v);return n!=null&&n>0?n:null;}
function ranged(v,lo,hi){var n=num(v);return n!=null&&n>=lo&&n<=hi?n:null;}
function fmtSig(n){if(typeof n!=="number"||!Number.isFinite(n))return "—";if(n===0)return "0";var s=n.toPrecision(6);
  if(/[eE]/.test(s)){var p=s.split(/[eE]/),m=p[0],e=parseInt(p[1],10),neg=m.charAt(0)==="-";
    if(neg)m=m.slice(1);var d=m.replace(".",""),dot=m.indexOf(".");
    var pos=(dot<0?m.length:dot)+e,out;
    if(pos<=0)out="0."+"0".repeat(-pos)+d;
    else if(pos>=d.length)out=d+"0".repeat(pos-d.length);
    else out=d.slice(0,pos)+"."+d.slice(pos);
    s=(neg?"-":"")+out;}
  if(s.indexOf(".")>=0)s=s.replace(/0+$/,"").replace(/\.$/,"");
  return s;}
function fmtP(n){if(typeof n!=="number"||!Number.isFinite(n))return "—";var a=Math.abs(n);
  if(a>=100)return n.toLocaleString("zh-TW",{minimumFractionDigits:2,maximumFractionDigits:2}); return fmtSig(n);}
function fmtPct(n){if(typeof n!=="number"||!Number.isFinite(n))return "—";var s=n.toFixed(2);
  if(Number(s)===0)return "0.00%";return (n>=0?"+":"")+s+"%";}
function esc2(s){return (typeof s==="string"?s:typeof s==="number"&&Number.isFinite(s)?String(s):"").replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function twTime(ts){try{if(typeof ts!=="number"||!Number.isFinite(ts)||ts<=0||ts>8640000000000000)return "";return new Date(ts).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false, hourCycle: "h23",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});}catch(e){return "";}}
function usMarketOpen(nowMs){
  try{var p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false, hourCycle: "h23"}).formatToParts(new Date(nowMs||Date.now()));
  var o={};p.forEach(function(x){o[x.type]=x.value;});
  var mins=(+o.hour)*60+(+o.minute);
  return ["Mon","Tue","Wed","Thu","Fri"].indexOf(o.weekday)>=0&&mins>=570&&mins<960;}catch(e){return null;}
}
async function tvScan(market,body){
  var ctl=new AbortController();var to=setTimeout(function(){ctl.abort();},12000);
  var r;try{r=await fetch("https://scanner.tradingview.com/"+market+"/scan",{method:"POST",signal:ctl.signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}finally{clearTimeout(to);}
  if(!r.ok)throw new Error("TradingView scanner HTTP "+r.status);
  var j=await r.json();return (j&&Array.isArray(j.data))?j.data.filter(function(x){return x&&typeof x.s==="string"&&Array.isArray(x.d)&&x.d.length===COLS.length;}):[];
}
function rowToItem(row,zh){
  var d=row.d||[],o={sym:row.s};
  COLS.forEach(function(c,i){o[c]=d[i];});
  o.name=(typeof o.name==="string"&&o.name.trim())?o.name:(row.s.split(":")[1]||row.s);
  o.zh=zh||o.description||"";
  return analyze(o);
}
function analyze(o){
  var close=pos(o.close),e20=pos(o.EMA20),e50=pos(o.EMA50),e200=pos(o.EMA200),
      rsi=ranged(o.RSI,0,100),rec=ranged(o["Recommend.All"],-1,1),
      rec4=ranged(o["Recommend.All|240"],-1,1),recW=ranged(o["Recommend.All|1W"],-1,1),
      macd=num(o["MACD.macd"]),sig=num(o["MACD.signal"]),
      perf1m=num(o["Perf.1M"]),atr=pos(o.ATR),adx=ranged(o.ADX,0,100);
  var score=0,reasons=[],counter=[],missing=0;
  if(close==null||e20==null||e50==null||e200==null||rsi==null||rec==null||macd==null||sig==null){o.score=null;o.dir="watch";o.grade="—";o.entryLo=o.entryHi=o.sl=o.tp1=o.tp2=null;
    o.reasons=["關鍵指標缺失（價/EMA20/50/200/RSI/評級/MACD），fail-closed 只觀察"];o.counter=[];return o;}
  if(e20!=null&&e50!=null&&e200!=null){
    if(close>e20&&e20>e50&&e50>e200){score+=30;reasons.push("多頭排列：價>EMA20>EMA50>EMA200");}
    else if(close<e20&&e20<e50&&e50<e200){score-=30;reasons.push("空頭排列：價<EMA20<EMA50<EMA200");}
    else if(close>e50){score+=12;reasons.push("價格在 EMA50 上方，中期偏多");}
    else{score-=12;reasons.push("價格在 EMA50 下方，中期偏空");}
  }else missing++;
  if(rec!=null){score+=rec*20;reasons.push("TradingView 日線綜合評級 "+rec.toFixed(2)+"（-1~1）");}
  if(rec4!=null){score+=rec4*10;if(Math.sign(rec4)!==Math.sign(rec||0)&&Math.abs(rec4)>0.3)counter.push("4H 評級與日線反向，短線不一致");}
  if(recW!=null){score+=recW*10;reasons.push("週線評級 "+recW.toFixed(2));}
  if(macd!=null&&sig!=null){if(macd>sig){score+=10;reasons.push("MACD 在訊號線上方");}else if(macd<sig){score-=10;reasons.push("MACD 在訊號線下方");}else counter.push("MACD 與訊號線重合，方向未明");}
  if(rsi>=70){score-=10;counter.push("RSI "+rsi.toFixed(0)+" 過熱，追高風險");}
  else if(rsi<=30){score+=6;counter.push("RSI "+rsi.toFixed(0)+" 超賣，可能反彈也可能續跌");}
  else if(rsi>=55){score+=8;reasons.push("RSI "+rsi.toFixed(0)+" 動能偏強");}
  else if(rsi<=45){score-=8;reasons.push("RSI "+rsi.toFixed(0)+" 動能偏弱");}
  if(perf1m!=null&&Math.abs(perf1m)<=200){score+=Math.max(-10,Math.min(10,perf1m));reasons.push("近一月 "+fmtPct(perf1m));}
  if(adx!=null&&adx>=25)reasons.push("ADX "+adx.toFixed(0)+" 趨勢強度足");
  else if(adx!=null&&adx<15)counter.push("ADX "+adx.toFixed(0)+" 無趨勢，方向訊號打折");
  score=Math.max(-100,Math.min(100,Math.round(score)));
  o.score=score;o.reasons=reasons;o.counter=counter;
  o.dir=score>=55?"long":(score<=-55?"short":"watch");
  var a=Math.abs(score);
  o.grade=a>=85?"S++":a>=75?"S+":a>=68?"S":a>=60?"A":a>=55?"B":"—";
  o.entryLo=o.entryHi=o.sl=o.tp1=o.tp2=null;
  if(o.dir!=="watch"){
    if(atr==null){o.dir="watch";o.grade="—";o.counter.push("ATR 缺失或異常，不給方向價位");}
    else{
      var risk=1.2*atr,sgn=o.dir==="long"?1:-1;
      var entryLo=close-0.3*atr,entryHi=close+0.3*atr;
      var sl=close-sgn*risk,tp1=close+sgn*2*risk,tp2=close+sgn*3.5*risk;
      var ok=[entryLo,entryHi,sl,tp1,tp2].every(function(v){return pos(v)!=null;})
        &&entryLo<=entryHi
        &&(o.dir==="long"?(sl<entryLo&&tp1>entryHi&&tp2>tp1)
                         :(sl>entryHi&&tp1<entryLo&&tp2<tp1));
      if(ok){o.entryLo=entryLo;o.entryHi=entryHi;o.sl=sl;o.tp1=tp1;o.tp2=tp2;}
      else{o.dir="watch";o.grade="—";o.counter.push("ATR 價位超出合理範圍，不給方向");}
    }
  }
  return o;
}
function staleAt(at,now){var n=typeof now==="number"&&Number.isFinite(now)?now:Date.now();
  return typeof at!=="number"||!Number.isFinite(at)||at<=0||at>n+60000||n-at>15*60000;}
function cardHtml(o,kind,at){
  if(!o||typeof o!=="object")o={};
  var sc=(typeof o.score==="number"&&Number.isFinite(o.score)&&o.score>=-100&&o.score<=100)?o.score:null;
  var chg=ranged(o.change,-100,1000),cls=chg==null?"":(chg>=0?"up":"down");
  var badge,dirCls="",stale=staleAt(at);
  /* 渲染層重驗：方向與分數門檻/價位幾何不一致（倒置計畫/分數反向）
     降觀察，不掛買點/做空徽章與價位（嚴者勝，不信單一 dir 欄位） */
  var lvOk=[o.entryLo,o.entryHi,o.sl,o.tp1,o.tp2].every(function(v){return pos(v)!=null;})
    &&o.entryLo<=o.entryHi
    &&(o.dir==="long"?(o.sl<o.entryLo&&o.tp1>o.entryHi&&o.tp2>o.tp1)
      :o.dir==="short"?(o.sl>o.entryHi&&o.tp1<o.entryLo&&o.tp2<o.tp1):false);
  var effDir=(!stale&&lvOk&&((o.dir==="long"&&sc!=null&&sc>=55)
    ||(o.dir==="short"&&sc!=null&&sc<=-55)))?o.dir:"watch";
  if(stale){badge="觀察（資料過舊）";}
  else if(effDir==="long"){badge=kind==="us"?"買點":"做多";dirCls="qualified-long";}
  else if(effDir==="short"){badge=kind==="us"?"避開·做空":"做空";dirCls="qualified-short";}
  else badge="觀察";
  var lv="";
  if(stale){
    lv='<div class="observe-note">資料過舊或時間異常：原方向與進場/止損/止盈價位已降為觀察，不顯示舊價位，切回本頁重掃後再判斷。</div>';
  }else if(effDir!=="watch"&&o.sl!=null){
    lv='<div class="levels">'
      +'<div class="level"><div class="l">進場區</div><div class="v mono">'+fmtP(o.entryLo)+'–'+fmtP(o.entryHi)+'</div></div>'
      +'<div class="level sl"><div class="l">止損</div><div class="v mono">'+fmtP(o.sl)+'</div></div>'
      +'<div class="level tp"><div class="l">TP1（2R）</div><div class="v mono">'+fmtP(o.tp1)+'</div></div>'
      +'<div class="level tp"><div class="l">TP2（3.5R）</div><div class="v mono">'+fmtP(o.tp2)+'</div></div></div>'
      +'<div class="invalidate"><b>失效條件：</b>收盤穿越止損即作廢，離開進場區不追；紙上驗證、非下單建議。</div>';
  }else{
    lv='<div class="observe-note">未達合格門檻（|分數|≥55，指標相關性高故門檻從嚴），只觀察不給假價位。</div>';
  }
  var meta=[];
  if(ranged(o.RSI,0,100)!=null)meta.push("RSI <b>"+num(o.RSI).toFixed(0)+"</b>");
  if(ranged(o.ADX,0,100)!=null)meta.push("ADX <b>"+num(o.ADX).toFixed(0)+"</b>");
  if(num(o["Perf.1M"])!=null)meta.push("近月 <b>"+fmtPct(num(o["Perf.1M"]))+"</b>");
  if(kind==="us"&&ranged(o.relative_volume_10d_calc,0,100)!=null)meta.push("相對量 <b>"+num(o.relative_volume_10d_calc).toFixed(1)+"x</b>");
  if(pos(o.price_52_week_high)!=null&&num(o.close)!=null)
    meta.push("距 52 週高 <b>"+fmtPct((num(o.close)/pos(o.price_52_week_high)-1)*100)+"</b>");
  var rs=(Array.isArray(o.reasons)?o.reasons:[]).map(function(r){return "<li>"+esc2(r)+"</li>";}).join("");
  var cs=(Array.isArray(o.counter)&&o.counter.length)?'<ul class="counter">'+o.counter.map(function(r){return "<li>反方："+esc2(r)+"</li>";}).join("")+"</ul>":"";
  var sub=(!stale&&effDir!=="watch")?"進場區 "+fmtP(o.entryLo)+"–"+fmtP(o.entryHi)+" · 止損 "+fmtP(o.sl)+" · TP1 "+fmtP(o.tp1)+" · 分數 "+(sc==null?"—":sc)
    :"分數 "+(sc==null?"—":sc)+" · "+(stale?"資料過舊，只觀察":(Array.isArray(o.counter)&&o.counter.length?o.counter[0]:"未達合格門檻，只觀察"));
  return '<details class="card sig-row '+dirCls+'"><summary class="sig-head">'
    +'<span class="sig-l1"><h3 class="sym">'+esc2(o.name)+'</h3>'
    +'<span class="sig-status badge '+(effDir==="long"?"long up":effDir==="short"?"short down":"watch muted-txt")+'">'+badge+(effDir!=="watch"&&!stale&&o.grade!=="—"&&["S++","S+","S","A","B"].indexOf(o.grade)>=0?" "+o.grade:"")+'</span>'
    +'<span class="price mono">'+fmtP(num(o.close))+'</span>'
    +'<span class="chg mono '+cls+'">'+fmtPct(chg)+'</span></span>'
    +'<span class="sig-l2 mono">'+esc2(sub)+'</span></summary><div class="sig-detail"><div class="sig-src">'+esc2(o.zh)+'</div>'
    +'<div class="score-row mono"><span>分數 '+(sc==null?"—":sc)+'</span>'
    +'<div class="score-bar" aria-hidden="true"><i style="left:'+(sc==null?50:(sc>=0?50:50+sc/2))+'%;width:'+(sc==null?0:Math.abs(sc)/2)+'%;background:var(--'+(sc>=0?"long":"short")+')"></i><span class="zero"></span></div>'
    +'<span>'+(stale?"觀察（舊資料）":effDir==="watch"?"觀察":effDir==="long"?"偏多":"偏空")+'</span></div>'
    +lv
    +(meta.length?'<div class="meta mono">'+meta.map(function(m){return "<span>"+m+"</span>";}).join("")+"</div>":"")
    +'<details class="analysis-fold"><summary>分析理由 · 新聞查證<span class="sr-only">（'+esc2(o.name)+'）</span></summary><div class="reason"><ul>'+rs+"</ul>"+cs
    +(window.DHNews?'<p class="pool-info">新聞查證與論壇：'+esc2(DHNews.forMarket(kind==="us"?"stocks":"forex",o.dir==="long"?1:o.dir==="short"?-1:0,o.name))+"</p>":"")
    +"</div></details>"
    +"</div></details>";
}

function freshnessText(at,now){
  if(typeof at!=="number"||!Number.isFinite(at)||at<=0)return "資料時間不明，fail-closed 只觀察";
  var nowMs=(typeof now==="number"&&Number.isFinite(now)&&now>0)?now:Date.now();
  var ageMs=(typeof at==="number"&&Number.isFinite(at)&&at>0&&at<=nowMs+60000)?Math.max(0,nowMs-at):null;
  if(ageMs==null)return "資料時間異常，價位僅供參考、重掃後再判斷";
  var ageMin=Math.floor(ageMs/60000); /* 分類用精確 ageMs，四捨五入不可把 15.4 分鐘藏成偏舊 */
  if(ageMs<=5*60000)return "資料新鮮（"+ageMin+" 分鐘前抓取）";
  if(ageMs<=15*60000)return "資料偏舊（"+ageMin+" 分鐘前抓取，切回本頁自動重掃）";
  return "資料過舊（"+ageMin+" 分鐘前抓取，價位僅供參考、切回本頁重掃後再判斷）";
}
function verdictLine(kind,items,at,now){
  items=(Array.isArray(items)?items:[]).filter(function(o){return o&&typeof o==="object";});
  /* 彙總只計分數達門檻的方向：dir 與分數不一致不計買點/做空（嚴者勝） */
  var longs=items.filter(function(o){return o.dir==="long"&&typeof o.score==="number"&&Number.isFinite(o.score)&&o.score>=55;});
  var shorts=items.filter(function(o){return o.dir==="short"&&typeof o.score==="number"&&Number.isFinite(o.score)&&o.score<=-55;});
  var scored=items.filter(function(o){return typeof o.score==="number"&&Number.isFinite(o.score)&&o.score>=-100&&o.score<=100;});
  var atNum=typeof at==="number"&&Number.isFinite(at)&&at>0?at:null;
  var nowNum=typeof now==="number"&&Number.isFinite(now)&&now>0?now:Date.now();
  if(atNum==null||atNum>nowNum+60000||nowNum-atNum>15*60000)
    return "結論：資料時間異常或過舊，只觀察不做。"+freshnessText(at,now)+"。";
  if(!items.length||!scored.length)
    return "結論：資料不足，只觀察不做。"+freshnessText(at,now)+"。";
  var avg=scored.reduce(function(a,o){return a+o.score;},0)/scored.length;
  var net=longs.length-shorts.length;
  var bias,action;
  if(net>0&&avg>10){bias="偏多";action=kind==="us"?"僅買點檔列入紙上驗證，回測守住才評估，不追高":"偏多檔為主，空方等觸發現在不做";}
  else if(net<0&&avg<-10){bias="偏空";action=kind==="us"?"避開弱勢股、不接刀，等止跌確認":"偏空檔為主，多方等觸發現在不做";}
  else if((net>0&&avg<-10)||(net<0&&avg>10)){bias="多空分歧";action="方向不一致，現在不做，等一致再評估";}
  else{bias="中性";action="等觸發現在不做";}
  if(kind==="us"&&usMarketOpen(nowNum)===false)action+="（目前休市，價位為最後收盤，開盤重掃確認再做）";
  var top=function(list){return list.slice(0,3).map(function(o){return o.name;})
    .filter(function(s){return typeof s==="string"&&s;}).join("、");};
  var parts=["結論："+bias+"（平均分數 "+(avg>=0?"+":"")+avg.toFixed(0)+"）",
    (kind==="us"?"買點 ":"做多 ")+longs.length+" 檔"+(longs.length?"（"+top(longs)+"）":""),
    (kind==="us"?"避開 ":"做空 ")+shorts.length+" 檔"+(shorts.length?"（"+top(shorts)+"）":""),
    "觀察 "+(items.length-longs.length-shorts.length)+" 檔",action,freshnessText(at,now)];
  return parts.join(" · ")+"。";
}
function render(kind){
  var st=store[kind],box=el(kind+"Cards"),meta=el(kind+"Meta");
  if(!box)return;
  /* 無障礙二審：卡片重建保留焦點序位與已展開明細 */
  var focusIdx=window.__dhA11y?window.__dhA11y.cap(box):-1,openIdx=[];
  if(box.querySelectorAll)box.querySelectorAll("details").forEach(function(d,i){if(d.open)openIdx.push(i);});
  function restoreFocus(){
    if(!box.querySelectorAll)return;
    box.querySelectorAll("details").forEach(function(d,i){if(openIdx.indexOf(i)>=0)d.open=true;});
    if(window.__dhA11y)window.__dhA11y.res(box,focusIdx);
  }
  if(!st.items){box.innerHTML='<div class="loading">資料載入中…</div>';restoreFocus();return;}
  var items=st.items.filter(function(o){
    if(st.filter==="long"&&o.dir!=="long")return false;
    if(st.filter==="short"&&o.dir!=="short")return false;
    if(st.filter==="watch"&&o.dir!=="watch")return false;
    if(st.search){var q=st.search.toUpperCase();
      if((o.name+" "+o.zh+" "+(o.description||"")).toUpperCase().indexOf(q)<0)return false;}
    return true;
  });
  var pages=Math.max(1,Math.ceil(items.length/PAGE));
  if(st.page>=pages)st.page=pages-1; if(st.page<0)st.page=0;
  var slice=items.slice(st.page*PAGE,st.page*PAGE+PAGE);
  box.innerHTML=slice.length?slice.map(function(o){return cardHtml(o,kind,st.at);}).join("")
    :'<div class="empty">沒有符合篩選的標的。</div>';
  restoreFocus();
  var pi=el(kind+"PageInfo");if(pi){if(pi.setAttribute&&(!pi.getAttribute||!pi.getAttribute("role")))pi.setAttribute("role","status");
    var piTxt=(st.page+1)+" / "+pages+"（共 "+items.length+" 檔）";
    if(pi.textContent!==piTxt)pi.textContent=piTxt;} /* 值沒變不重設防洗版 */
  var pv=el(kind+"PagePrev"),nx=el(kind+"PageNext");if(pv)pv.disabled=st.page<=0;if(nx)nx.disabled=st.page>=pages-1;
  var stStale=staleAt(st.at);
  var longs=stStale?0:st.items.filter(function(o){return o.dir==="long";}).length;
  var shorts=stStale?0:st.items.filter(function(o){return o.dir==="short";}).length;
  var open=usMarketOpen();
  if(meta&&st.error&&!st.items.length)meta.innerHTML='<div class="reco-empty"><div class="big">資料暫時讀不到</div>'+esc2(st.error)+'。fail-closed 不給價位。</div>';
  else if(meta)meta.innerHTML='<div class="reco-empty" style="text-align:left"><b>'+esc2(verdictLine(kind,st.items,st.at))+'</b><br>'
    +(st.error?'<span class="down">⚠ 本輪更新失敗（'+esc2(st.error)+'），以下為舊資料，價位降參考。</span><br>':"")
    +(st.partial?'<span class="down">⚠ 部分市場讀不到（'+esc2(st.partial)+'），該市場標的缺席不造假。</span><br>':"")
    +(kind==="us"
      ?"美股掃描市值前段 "+st.items.length+" 檔：買點 <b>"+longs+"</b>、避開 <b>"+shorts+"</b>。美股"+(open===true?"盤中":open===false?"已休市，顯示最後收盤":"")+"。"
      :"CFD/外匯 "+st.items.length+" 檔：做多 <b>"+longs+"</b>、做空 <b>"+shorts+"</b>。")
    +"<br>資料：TradingView 公開 scanner，抓取於台灣時間 "+twTime(st.at)+"。"
    +(kind==="us"?"美股報價可能延遲約 15 分鐘，非即時成交價；盤中/休市判斷未含美國假日與提前收盤日。"
                 :"CFD/外匯為指示性報價（各券商點差與隔夜費不同），非交易所即時成交價；槓桿可能損失全部本金，週末/休市為最後報價，開盤重掃確認再做。")
    +"分數為公開指標證據加權，未校準勝率，非投資建議、不保證獲利。</div>";
  var cnt=el(kind==="us"?"cntUs":"cntCfd");
  if(cnt)cnt.textContent=(kind==="us"?"買點 ":"多空 ")+(kind==="us"?longs:longs+"/"+shorts);
  var nav=el(kind==="us"?"navUsCount":"navCfdCount");
  if(nav)nav.textContent=kind==="us"?longs:(longs+shorts);
}
async function scanUs(force){
  var st=store.us;
  if(st.loading)return;
  if(!force&&st.items&&st.at<=Date.now()+60000&&Date.now()-st.at<5*60000){render("us");return;} /* at 在未來=裝置時鐘倒退，不重用舊資料 */
  st.loading=true;render("us");
  try{
    var rows=await tvScan("america",{
      filter:[{left:"type",operation:"equal",right:"stock"},
              {left:"market_cap_basic",operation:"greater",right:10000000000},
              {left:"volume",operation:"greater",right:300000}],
      options:{lang:"en"},columns:COLS,
      sort:{sortBy:"market_cap_basic",sortOrder:"desc"},range:[0,140]});
    var seen={},items=[];
    rows.forEach(function(r){if(seen["sym:"+r.s])return; seen["sym:"+r.s]=1;
      var it=rowToItem(r);
      var key=(it.name+"|"+(it.description||"")).toLowerCase();
      if(seen[key])return; seen[key]=1; items.push(it);});
    items.sort(function(a,b){return Math.abs(b.score||0)-Math.abs(a.score||0);});
    st.items=items;st.at=Date.now();st.error=null;st.partial=null;
  }catch(e){
    var meta=el("usMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">美股資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給買點，稍後切回美股分頁自動重試。</div>';
    if(!st.items||!st.items.length){st.items=[];st.at=0;}st.error=e.message;
  }
  st.loading=false;render("us");
}
async function scanCfd(force){
  var st=store.cfd;
  if(st.loading)return;
  if(!force&&st.items&&st.at<=Date.now()+60000&&Date.now()-st.at<5*60000){render("cfd");return;}
  st.loading=true;render("cfd");
  try{
    var byMarket={};
    CFD_LIST.forEach(function(x){(byMarket[x.m]=byMarket[x.m]||[]).push(x);});
    var zhMap={};CFD_LIST.forEach(function(x){zhMap[x.s]=x.zh;});
    var markets=Object.keys(byMarket);
    var settled=await Promise.allSettled(markets.map(function(m){
      return tvScan(m,{symbols:{tickers:byMarket[m].map(function(x){return x.s;}),query:{types:[]}},columns:COLS});
    }));
    var all=[],failed=[],got={};
    settled.forEach(function(r,i){
      if(r.status==="fulfilled")r.value.forEach(function(row){
        if(got[row.s]||!zhMap[row.s])return; /* 未請求標的不混入 */
        got[row.s]=1; all.push(rowToItem(row,zhMap[row.s]));});
      else failed.push(markets[i]);
    });
    var missingSyms=CFD_LIST.filter(function(x){return !got[x.s];})
      .map(function(x){return x.zh;});
    if(!all.length)throw new Error("CFD 全部市場讀不到（"+failed.join("、")+"）");
    all.sort(function(a,b){return Math.abs(b.score||0)-Math.abs(a.score||0);});
    st.items=all;st.at=Date.now();st.error=null;
    st.partial=(failed.length||missingSyms.length)?failed.concat(missingSyms).join("、"):null;
  }catch(e){
    var meta=el("cfdMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">CFD 資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給方向，稍後切回 CFD 分頁自動重試。</div>';
    if(!st.items||!st.items.length){st.items=[];st.at=0;}st.error=e.message;
  }
  st.loading=false;render("cfd");
}
function bind(kind){
  document.querySelectorAll("[data-"+kind+"filter]").forEach(function(b){
    b.addEventListener("click",function(){
      store[kind].filter=b.getAttribute("data-"+kind+"filter");store[kind].page=0;
      document.querySelectorAll("[data-"+kind+"filter]").forEach(function(x){
        x.setAttribute("aria-pressed",x===b?"true":"false");});
      render(kind);
    });
  });
  var s=el(kind+"SearchInput");
  if(s)s.addEventListener("input",function(){store[kind].search=s.value;store[kind].page=0;render(kind);});
  var prev=el(kind+"PagePrev"),next=el(kind+"PageNext");
  if(prev)prev.addEventListener("click",function(){if(store[kind].page>0){store[kind].page--;render(kind);window.scrollTo({top:0,behavior:(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)?"auto":"smooth"});}});
  if(next)next.addEventListener("click",function(){store[kind].page++;render(kind);window.scrollTo({top:0,behavior:(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)?"auto":"smooth"});});
}
bind("us");bind("cfd");
if(document.addEventListener)document.addEventListener("visibilitychange",function(){
  if(document.hidden)return;
  var u=el("usView"),c=el("cfdView");
  if(u&&!u.hidden)scanUs(false); /* 回前景重掃/重判過期，舊買點不掛著 */
  if(c&&!c.hidden)scanCfd(false);
});
window.scanUs=scanUs;window.scanCfd=scanCfd;
window.__usCfdAnalyze=analyze;window.__usCfdCardHtml=cardHtml;window.__usCfdVerdict=verdictLine;window.__usCfdFreshness=freshnessText; /* 供測試 */
})();
