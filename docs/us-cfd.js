"use strict";
/* 美股專區 + CFD 分析預測專區
   數據：TradingView 公開 scanner（瀏覽器直連）。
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
function num(v){return (typeof v==="number"&&isFinite(v))?v:null;}
function fmtP(n){if(n==null)return "—";var a=Math.abs(n);
  if(a>=10000)return n.toLocaleString("en-US",{maximumFractionDigits:0});
  if(a>=100)return n.toFixed(2); if(a>=1)return n.toFixed(3); return n.toFixed(5);}
function fmtPct(n){if(n==null)return "—";return (n>=0?"+":"")+n.toFixed(2)+"%";}
function esc2(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
function twTime(ts){try{return new Date(ts).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});}catch(e){return "";}}
function usMarketOpen(){
  try{var p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false}).formatToParts(new Date());
  var o={};p.forEach(function(x){o[x.type]=x.value;});
  var mins=(+o.hour)*60+(+o.minute);
  return ["Mon","Tue","Wed","Thu","Fri"].indexOf(o.weekday)>=0&&mins>=570&&mins<960;}catch(e){return null;}
}
async function tvScan(market,body){
  var ctl=new AbortController();var to=setTimeout(function(){ctl.abort();},12000);
  var r;try{r=await fetch("https://scanner.tradingview.com/"+market+"/scan",{method:"POST",signal:ctl.signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}finally{clearTimeout(to);}
  if(!r.ok)throw new Error("TradingView scanner HTTP "+r.status);
  var j=await r.json();return (j&&j.data)||[];
}
function rowToItem(row,zh){
  var d=row.d||[],o={sym:row.s};
  COLS.forEach(function(c,i){o[c]=d[i];});
  o.name=o.name||row.s.split(":")[1]||row.s;
  o.zh=zh||o.description||"";
  return analyze(o);
}
function analyze(o){
  var close=num(o.close),e20=num(o.EMA20),e50=num(o.EMA50),e200=num(o.EMA200),
      rsi=num(o.RSI),rec=num(o["Recommend.All"]),rec4=num(o["Recommend.All|240"]),
      recW=num(o["Recommend.All|1W"]),macd=num(o["MACD.macd"]),sig=num(o["MACD.signal"]),
      perf1m=num(o["Perf.1M"]),atr=num(o.ATR),adx=num(o.ADX);
  var score=0,reasons=[],counter=[],missing=0;
  if(close==null||e50==null||rsi==null){o.score=null;o.dir="watch";o.grade="—";
    o.reasons=["關鍵指標缺失，fail-closed 只觀察"];o.counter=[];return o;}
  if(e20!=null&&e50!=null&&e200!=null){
    if(close>e20&&e20>e50&&e50>e200){score+=30;reasons.push("多頭排列：價>EMA20>EMA50>EMA200");}
    else if(close<e20&&e20<e50&&e50<e200){score-=30;reasons.push("空頭排列：價<EMA20<EMA50<EMA200");}
    else if(close>e50){score+=12;reasons.push("價格在 EMA50 上方，中期偏多");}
    else{score-=12;reasons.push("價格在 EMA50 下方，中期偏空");}
  }else missing++;
  if(rec!=null){score+=rec*20;reasons.push("TradingView 日線綜合評級 "+rec.toFixed(2)+"（-1~1）");}
  if(rec4!=null){score+=rec4*10;if(Math.sign(rec4)!==Math.sign(rec||0)&&Math.abs(rec4)>0.3)counter.push("4H 評級與日線反向，短線不一致");}
  if(recW!=null){score+=recW*10;reasons.push("週線評級 "+recW.toFixed(2));}
  if(macd!=null&&sig!=null){if(macd>sig){score+=10;reasons.push("MACD 在訊號線上方");}else{score-=10;reasons.push("MACD 在訊號線下方");}}
  if(rsi>=70){score-=10;counter.push("RSI "+rsi.toFixed(0)+" 過熱，追高風險");}
  else if(rsi<=30){score+=6;counter.push("RSI "+rsi.toFixed(0)+" 超賣，可能反彈也可能續跌");}
  else if(rsi>=55){score+=8;reasons.push("RSI "+rsi.toFixed(0)+" 動能偏強");}
  else if(rsi<=45){score-=8;reasons.push("RSI "+rsi.toFixed(0)+" 動能偏弱");}
  if(perf1m!=null){score+=Math.max(-10,Math.min(10,perf1m));reasons.push("近一月 "+fmtPct(perf1m));}
  if(adx!=null&&adx>=25)reasons.push("ADX "+adx.toFixed(0)+" 趨勢強度足");
  else if(adx!=null&&adx<15)counter.push("ADX "+adx.toFixed(0)+" 無趨勢，方向訊號打折");
  score=Math.max(-100,Math.min(100,Math.round(score)));
  o.score=score;o.reasons=reasons;o.counter=counter;
  o.dir=score>=55?"long":(score<=-55?"short":"watch");
  var a=Math.abs(score);
  o.grade=a>=85?"S++":a>=75?"S+":a>=68?"S":a>=60?"A":a>=55?"B":"—";
  if(o.dir!=="watch"&&atr!=null&&atr>0){
    var risk=1.2*atr,sgn=o.dir==="long"?1:-1;
    o.entryLo=close-0.3*atr;o.entryHi=close+0.3*atr;
    o.sl=close-sgn*risk;o.tp1=close+sgn*2*risk;o.tp2=close+sgn*3.5*risk;
  }
  return o;
}
function cardHtml(o,kind){
  var chg=num(o.change),cls=chg==null?"":(chg>=0?"up":"down");
  var badge,dirCls="";
  if(o.dir==="long"){badge=kind==="us"?"買點":"做多";dirCls="qualified-long";}
  else if(o.dir==="short"){badge=kind==="us"?"避開":"做空";dirCls="qualified-short";}
  else badge="觀察";
  var lv="";
  if(o.sl!=null){
    lv='<div class="levels">'
      +'<div class="level"><div class="l">進場區</div><div class="v mono">'+fmtP(o.entryLo)+'–'+fmtP(o.entryHi)+'</div></div>'
      +'<div class="level sl"><div class="l">止損</div><div class="v mono">'+fmtP(o.sl)+'</div></div>'
      +'<div class="level tp"><div class="l">TP1（2R）</div><div class="v mono">'+fmtP(o.tp1)+'</div></div>'
      +'<div class="level tp"><div class="l">TP2（3.5R）</div><div class="v mono">'+fmtP(o.tp2)+'</div></div></div>';
  }else{
    lv='<div class="observe-note">未達合格門檻（|分數|≥55，指標相關性高故門檻從嚴），只觀察不給假價位。</div>';
  }
  var meta=[];
  if(num(o.RSI)!=null)meta.push("RSI <b>"+o.RSI.toFixed(0)+"</b>");
  if(num(o.ADX)!=null)meta.push("ADX <b>"+o.ADX.toFixed(0)+"</b>");
  if(num(o["Perf.1M"])!=null)meta.push("1月 <b>"+fmtPct(o["Perf.1M"])+"</b>");
  if(kind==="us"&&num(o.relative_volume_10d_calc)!=null)meta.push("相對量 <b>"+o.relative_volume_10d_calc.toFixed(1)+"x</b>");
  if(num(o.price_52_week_high)!=null&&num(o.close)!=null)
    meta.push("距52週高 <b>"+fmtPct((o.close/o.price_52_week_high-1)*100)+"</b>");
  var rs=o.reasons.map(function(r){return "<li>"+esc2(r)+"</li>";}).join("");
  var cs=o.counter.length?'<ul class="counter">'+o.counter.map(function(r){return "<li>反方："+esc2(r)+"</li>";}).join("")+"</ul>":"";
  return '<article class="card '+dirCls+'">'
    +'<div class="card-head"><div class="sym">'+esc2(o.name)+'<small>'+esc2(o.zh)+'</small></div>'
    +'<span class="badge '+(o.dir==="long"?"long":o.dir==="short"?"short":"watch")+'">'+badge+(o.grade!=="—"?" "+o.grade:"")+'</span>'
    +'<div class="pricebox"><div class="price mono">'+fmtP(num(o.close))+'</div>'
    +'<div class="chg mono '+cls+'">'+fmtPct(chg)+'</div></div></div>'
    +'<div class="score-row"><span>分數 '+(o.score==null?"—":o.score)+'</span>'
    +'<div class="score-bar"><i style="left:'+(o.score==null?50:(o.score>=0?50:50+o.score/2))+'%;width:'+(o.score==null?0:Math.abs(o.score)/2)+'%;background:var(--'+(o.score>=0?"long":"short")+')"></i><span class="zero"></span></div>'
    +'<span>'+(o.dir==="watch"?"觀察":o.dir==="long"?"偏多":"偏空")+'</span></div>'
    +lv
    +(meta.length?'<div class="meta">'+meta.map(function(m){return "<span>"+m+"</span>";}).join("")+"</div>":"")
    +'<details class="analysis-fold"><summary>分析理由 · 新聞查證</summary><div class="reason"><ul>'+rs+"</ul>"+cs
    +(window.DHNews?'<p class="pool-info">新聞查證與論壇：'+esc2(DHNews.forMarket(kind==="us"?"stocks":"forex",o.dir==="long"?1:o.dir==="short"?-1:0,o.name))+"</p>":"")
    +"</div></details>"
    +"</article>";
}

function freshnessText(at,now){
  if(!at||!isFinite(at)||at<=0)return "資料時間不明，fail-closed 只觀察";
  var ageMin=Math.max(0,Math.round(((now||Date.now())-at)/60000));
  if(ageMin<=5)return "資料新鮮（"+ageMin+" 分鐘前抓取）";
  if(ageMin<=15)return "資料偏舊（"+ageMin+" 分鐘前抓取，切回本頁自動重掃）";
  return "資料過舊（"+ageMin+" 分鐘前抓取，價位僅供參考、切回本頁重掃後再判斷）";
}
function verdictLine(kind,items,at,now){
  items=items||[];
  var longs=items.filter(function(o){return o.dir==="long";});
  var shorts=items.filter(function(o){return o.dir==="short";});
  var scored=items.filter(function(o){return o.score!=null&&isFinite(o.score);});
  if(!items.length||!scored.length)
    return "結論：資料不足，只觀察不做。"+freshnessText(at,now)+"。";
  var avg=scored.reduce(function(a,o){return a+o.score;},0)/scored.length;
  var net=longs.length-shorts.length;
  var bias,action;
  if(net>0&&avg>10){bias="偏多";action=kind==="us"?"只挑買點檔、回測守住再進，不追高":"做多優先，空單等觸發";}
  else if(net<0&&avg<-10){bias="偏空";action=kind==="us"?"避開弱勢股、不接刀，等止跌確認":"做空優先，多單等觸發";}
  else if((net>0&&avg<-10)||(net<0&&avg>10)){bias="多空分歧";action="方向不一致，現在不做，等一致再出手";}
  else{bias="中性";action="等觸發現在不做";}
  var top=function(list){return list.slice(0,3).map(function(o){return o.name;}).join("、");};
  var parts=["結論："+bias+"（平均分數 "+(avg>=0?"+":"")+avg.toFixed(0)+"）",
    (kind==="us"?"買點 ":"做多 ")+longs.length+" 檔"+(longs.length?"（"+top(longs)+"）":""),
    (kind==="us"?"避開 ":"做空 ")+shorts.length+" 檔"+(shorts.length?"（"+top(shorts)+"）":""),
    "觀察 "+(items.length-longs.length-shorts.length)+" 檔",action,freshnessText(at,now)];
  return parts.join(" · ")+"。";
}
function render(kind){
  var st=store[kind],box=el(kind+"Cards"),meta=el(kind+"Meta");
  if(!box)return;
  if(!st.items){box.innerHTML='<div class="loading">資料載入中…</div>';return;}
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
  box.innerHTML=slice.length?slice.map(function(o){return cardHtml(o,kind);}).join("")
    :'<div class="empty">沒有符合篩選的標的。</div>';
  var pi=el(kind+"PageInfo");if(pi)pi.textContent=(st.page+1)+" / "+pages+"（共 "+items.length+" 檔）";
  var longs=st.items.filter(function(o){return o.dir==="long";}).length;
  var shorts=st.items.filter(function(o){return o.dir==="short";}).length;
  var open=usMarketOpen();
  if(meta&&st.error&&!st.items.length)meta.innerHTML='<div class="reco-empty"><div class="big">資料暫時讀不到</div>'+esc2(st.error)+'。fail-closed 不給價位。</div>';
  else if(meta)meta.innerHTML='<div class="reco-empty" style="text-align:left"><b>'+esc2(verdictLine(kind,st.items,st.at))+'</b><br>'
    +(st.error?'<span class="down">⚠ 本輪更新失敗（'+esc2(st.error)+'），以下為舊資料，價位降參考。</span><br>':"")
    +(st.partial?'<span class="down">⚠ 部分市場讀不到（'+esc2(st.partial)+'），該市場標的缺席不造假。</span><br>':"")
    +(kind==="us"
      ?"美股掃描市值前段 "+st.items.length+" 檔：買點 <b>"+longs+"</b>、避開 <b>"+shorts+"</b>。美股"+(open===true?"盤中":open===false?"已休市，顯示最後收盤":"")+"。"
      :"CFD/外匯 "+st.items.length+" 檔：做多 <b>"+longs+"</b>、做空 <b>"+shorts+"</b>。")
    +"<br>數據：TradingView 公開 scanner，抓取於台灣時間 "+twTime(st.at)+"。"
    +(kind==="us"?"美股報價可能延遲約 15 分鐘，非即時成交價。"
                 :"CFD/外匯為指示性報價（各券商點差不同），非交易所即時成交價。")
    +"分數為公開指標證據加權，未校準勝率，不保證獲利。</div>";
  var cnt=el(kind==="us"?"cntUs":"cntCfd");
  if(cnt)cnt.textContent=(kind==="us"?"買點 ":"多空 ")+(kind==="us"?longs:longs+"/"+shorts);
  var nav=el(kind==="us"?"navUsCount":"navCfdCount");
  if(nav)nav.textContent=kind==="us"?longs:(longs+shorts);
}
async function scanUs(force){
  var st=store.us;
  if(st.loading)return;
  if(!force&&st.items&&Date.now()-st.at<5*60000){render("us");return;}
  st.loading=true;render("us");
  try{
    var rows=await tvScan("america",{
      filter:[{left:"type",operation:"equal",right:"stock"},
              {left:"market_cap_basic",operation:"greater",right:10000000000},
              {left:"volume",operation:"greater",right:300000}],
      options:{lang:"en"},columns:COLS,
      sort:{sortBy:"market_cap_basic",sortOrder:"desc"},range:[0,140]});
    var seen={},items=[];
    rows.forEach(function(r){var it=rowToItem(r);
      var key=(it.description||it.name).toLowerCase();
      if(seen[key])return; seen[key]=1; items.push(it);});
    items.sort(function(a,b){return Math.abs(b.score||0)-Math.abs(a.score||0);});
    st.items=items;st.at=Date.now();st.error=null;st.partial=null;
  }catch(e){
    var meta=el("usMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">美股資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給買點，稍後切回美股頁籤自動重試。</div>';
    if(!st.items||!st.items.length){st.items=[];st.at=0;}st.error=e.message;
  }
  st.loading=false;render("us");
}
async function scanCfd(force){
  var st=store.cfd;
  if(st.loading)return;
  if(!force&&st.items&&Date.now()-st.at<5*60000){render("cfd");return;}
  st.loading=true;render("cfd");
  try{
    var byMarket={};
    CFD_LIST.forEach(function(x){(byMarket[x.m]=byMarket[x.m]||[]).push(x);});
    var zhMap={};CFD_LIST.forEach(function(x){zhMap[x.s]=x.zh;});
    var markets=Object.keys(byMarket);
    var settled=await Promise.allSettled(markets.map(function(m){
      return tvScan(m,{symbols:{tickers:byMarket[m].map(function(x){return x.s;}),query:{types:[]}},columns:COLS});
    }));
    var all=[],failed=[];
    settled.forEach(function(r,i){
      if(r.status==="fulfilled")r.value.forEach(function(row){all.push(rowToItem(row,zhMap[row.s]));});
      else failed.push(markets[i]);
    });
    if(!all.length)throw new Error("CFD 全部市場讀不到（"+failed.join("、")+"）");
    all.sort(function(a,b){return Math.abs(b.score||0)-Math.abs(a.score||0);});
    st.items=all;st.at=Date.now();st.error=null;
    st.partial=failed.length?failed.join("、"):null;
  }catch(e){
    var meta=el("cfdMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">CFD 資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給方向，稍後切回 CFD 頁籤自動重試。</div>';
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
  if(prev)prev.addEventListener("click",function(){if(store[kind].page>0){store[kind].page--;render(kind);window.scrollTo({top:0,behavior:"smooth"});}});
  if(next)next.addEventListener("click",function(){store[kind].page++;render(kind);window.scrollTo({top:0,behavior:"smooth"});});
}
bind("us");bind("cfd");
window.scanUs=scanUs;window.scanCfd=scanCfd;
window.__usCfdAnalyze=analyze;window.__usCfdVerdict=verdictLine;window.__usCfdFreshness=freshnessText; /* 供測試 */
})();
