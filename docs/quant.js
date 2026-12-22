"use strict";
/* 量化交易專區預測
   跨資產（加密/指數/商品/外匯）四個獨立量化模型集成投票：
   1 趨勢動量（EMA 排列 + 月動量） 2 均值回歸（RSI + 布林位置 + 隨機指標）
   3 波動率制度（ATR% + ADX + 布林寬度 → 趨勢/盤整分類與波動目標倉位係數）
   4 多週期共振（日線/4H/週線綜合評級一致性）
   嚴格共識才給方向：|集成票|≥0.5 且至少 3 個方向模型同向，否則只觀察不給假價位。
   數據：TradingView 公開 scanner（瀏覽器直連），可能延遲、CFD/外匯為指示性報價。
   模型為公開規則集成，未經樣本外回測驗證勝率，不保證獲利；預估區間為 ATR 統計波動範圍，非價格保證。
   分數定義（問題3）：集成票與網站主訊號分數、後台封存分數三套定義不同，
   等級字樣相同不代表同等合格；加密標的與主訊號不一致時以主訊號為準、
   本面板不給進場價位（跨面板一致性，較嚴者準則）。 */
(function(){
var COLS=["name","description","close","change","RSI","Stoch.K",
"EMA20","EMA50","EMA200","MACD.macd","MACD.signal","ADX","ATR",
"BB.upper","BB.lower","Recommend.All","Recommend.All|240","Recommend.All|1W","Perf.1M","Perf.W"];
var LIST=[
 {m:"crypto",s:"BINANCE:BTCUSDT",zh:"比特幣",cls:"加密"},{m:"crypto",s:"BINANCE:ETHUSDT",zh:"以太幣",cls:"加密"},
 {m:"crypto",s:"BINANCE:SOLUSDT",zh:"Solana",cls:"加密"},{m:"crypto",s:"BINANCE:XRPUSDT",zh:"瑞波幣",cls:"加密"},
 {m:"crypto",s:"BINANCE:DOGEUSDT",zh:"狗狗幣",cls:"加密"},{m:"crypto",s:"BINANCE:ADAUSDT",zh:"Cardano",cls:"加密"},
 {m:"crypto",s:"BINANCE:LINKUSDT",zh:"Chainlink",cls:"加密"},{m:"crypto",s:"BINANCE:AVAXUSDT",zh:"Avalanche",cls:"加密"},
 {m:"cfd",s:"SP:SPX",zh:"S&P 500 指數",cls:"指數"},{m:"america",s:"NASDAQ:QQQ",zh:"那斯達克100（QQQ）",cls:"指數"},
 {m:"cfd",s:"TVC:DEU40",zh:"德國 DAX",cls:"指數"},{m:"cfd",s:"TVC:VIX",zh:"VIX 恐慌指數",cls:"指數"},
 {m:"cfd",s:"TVC:DXY",zh:"美元指數",cls:"指數"},{m:"cfd",s:"TVC:GOLD",zh:"黃金",cls:"商品"},
 {m:"cfd",s:"TVC:SILVER",zh:"白銀",cls:"商品"},{m:"cfd",s:"TVC:USOIL",zh:"WTI 原油",cls:"商品"},
 {m:"forex",s:"FX:EURUSD",zh:"歐元/美元",cls:"外匯"},{m:"forex",s:"FX:GBPUSD",zh:"英鎊/美元",cls:"外匯"},
 {m:"forex",s:"FX:USDJPY",zh:"美元/日圓",cls:"外匯"},{m:"forex",s:"FX:AUDUSD",zh:"澳幣/美元",cls:"外匯"}];
var store={items:null,at:0,loading:false,filter:"all",search:"",page:0};
var PAGE=12;
function el(id){return document.getElementById(id);}
function num(v){return (typeof v==="number"&&isFinite(v))?v:null;}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
function fmtP(n){if(n==null)return "—";var a=Math.abs(n);
  if(a>=10000)return n.toLocaleString("en-US",{maximumFractionDigits:0});
  if(a>=100)return n.toFixed(2); if(a>=1)return n.toFixed(3); return n.toFixed(5);}
function fmtPct(n){if(n==null)return "—";return (n>=0?"+":"")+n.toFixed(2)+"%";}
function esc2(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
function twTime(ts){try{return new Date(ts).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});}catch(e){return "";}}
async function tvScan(market,body){
  var ctl=new AbortController();var to=setTimeout(function(){ctl.abort();},12000);
  var r;try{r=await fetch("https://scanner.tradingview.com/"+market+"/scan",{method:"POST",signal:ctl.signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}finally{clearTimeout(to);}
  if(!r.ok)throw new Error("TradingView scanner HTTP "+r.status);
  var j=await r.json();return (j&&j.data)||[];
}
/* 四模型：每模型回傳 vote -1~1（正=偏多）與說明；缺資料回傳 null（不投票） */
function modelTrend(o){
  var c=num(o.close),e20=num(o.EMA20),e50=num(o.EMA50),e200=num(o.EMA200),p1m=num(o["Perf.1M"]);
  if(c==null||e50==null)return null;
  var v=0,notes=[];
  if(e20!=null&&e200!=null){
    if(c>e20&&e20>e50&&e50>e200){v+=0.6;notes.push("多頭排列 價>EMA20>50>200");}
    else if(c<e20&&e20<e50&&e50<e200){v-=0.6;notes.push("空頭排列 價<EMA20<50<200");}
    else if(c>e50){v+=0.25;notes.push("價在 EMA50 上方");}
    else{v-=0.25;notes.push("價在 EMA50 下方");}
  }else{v+=c>e50?0.25:-0.25;notes.push(c>e50?"價在 EMA50 上方":"價在 EMA50 下方");}
  if(p1m!=null){v+=clamp(p1m/15,-0.4,0.4);notes.push("月動量 "+fmtPct(p1m));}
  return {name:"趨勢動量",vote:clamp(v,-1,1),notes:notes};
}
function modelMeanRev(o){
  var c=num(o.close),rsi=num(o.RSI),bu=num(o["BB.upper"]),bl=num(o["BB.lower"]),k=num(o["Stoch.K"]);
  if(c==null||rsi==null)return null;
  var v=0,notes=[];
  if(rsi>=75){v-=0.5;notes.push("RSI "+rsi.toFixed(0)+" 極端過熱，回歸壓力");}
  else if(rsi>=65){v-=0.25;notes.push("RSI "+rsi.toFixed(0)+" 偏熱");}
  else if(rsi<=25){v+=0.5;notes.push("RSI "+rsi.toFixed(0)+" 極端超賣，反彈機會");}
  else if(rsi<=35){v+=0.25;notes.push("RSI "+rsi.toFixed(0)+" 偏冷");}
  else notes.push("RSI "+rsi.toFixed(0)+" 中性區");
  if(bu!=null&&bl!=null&&bu>bl){
    var pos=(c-bl)/(bu-bl); /* 布林位置 0=下軌 1=上軌 */
    if(pos>=0.95){v-=0.3;notes.push("貼布林上軌（位置 "+pos.toFixed(2)+"），追高風險");}
    else if(pos<=0.05){v+=0.3;notes.push("貼布林下軌（位置 "+pos.toFixed(2)+"），殺低風險");}
    else notes.push("布林位置 "+pos.toFixed(2));
    o.bbPos=pos;
  }
  if(k!=null){if(k>=85){v-=0.2;notes.push("隨機指標 K "+k.toFixed(0)+" 超買");}
    else if(k<=15){v+=0.2;notes.push("隨機指標 K "+k.toFixed(0)+" 超賣");}}
  return {name:"均值回歸",vote:clamp(v,-1,1),notes:notes};
}
function modelVolRegime(o){
  var c=num(o.close),atr=num(o.ATR),adx=num(o.ADX),bu=num(o["BB.upper"]),bl=num(o["BB.lower"]);
  if(c==null||atr==null||atr<=0||c<=0)return null;
  var atrPct=atr/c*100;
  var bbw=(bu!=null&&bl!=null&&c>0)?(bu-bl)/c*100:null;
  var regime,notes=["ATR 波動 "+atrPct.toFixed(2)+"%/日"];
  if(adx!=null)notes.push("ADX "+adx.toFixed(0));
  if(bbw!=null)notes.push("布林寬度 "+bbw.toFixed(1)+"%");
  if(adx!=null&&adx>=25)regime="趨勢市";
  else if(adx!=null&&adx<15)regime="盤整市";
  else regime="過渡市";
  /* 波動目標倉位係數：以 1.5% 日波動為基準，波動越高倉位越小，夾在 0.25~1.5 */
  var sizeFactor=clamp(1.5/atrPct,0.25,1.5);
  notes.push(regime+"；波動目標倉位係數 ×"+sizeFactor.toFixed(2));
  o.atrPct=atrPct;o.regime=regime;o.sizeFactor=sizeFactor;
  /* 波動制度本身不判方向，只調權重：趨勢市放大動量、盤整市放大回歸（在集成時用） */
  return {name:"波動制度",vote:null,regime:regime,notes:notes};
}
function modelMtf(o){
  var d=num(o["Recommend.All"]),h4=num(o["Recommend.All|240"]),w=num(o["Recommend.All|1W"]);
  if(d==null&&h4==null&&w==null)return null;
  var vals=[d,h4,w].filter(function(x){return x!=null;});
  var avg=vals.reduce(function(a,b){return a+b;},0)/vals.length;
  var agree=vals.filter(function(x){return Math.sign(x)===Math.sign(avg)&&Math.abs(x)>0.1;}).length;
  var notes=["日線 "+(d==null?"—":d.toFixed(2))+"／4H "+(h4==null?"—":h4.toFixed(2))+"／週線 "+(w==null?"—":w.toFixed(2)),
             agree+"/"+vals.length+" 週期同向"];
  return {name:"多週期共振",vote:clamp(avg,-1,1),notes:notes,agree:agree,total:vals.length};
}
function analyze(o){
  var close=num(o.close);
  o.models=[modelTrend(o),modelMeanRev(o),modelVolRegime(o),modelMtf(o)];
  var dirModels=o.models.filter(function(m){return m&&m.vote!=null;});
  if(close==null||dirModels.length<2){
    o.ensemble=null;o.dir="watch";o.grade="—";
    o.conclusion="關鍵指標缺失，fail-closed 只觀察，不給預測方向與價位。";
    return o;
  }
  /* 集成權重依波動制度調整：趨勢市動量權重高、盤整市回歸權重高 */
  var weights={"趨勢動量":0.4,"均值回歸":0.25,"多週期共振":0.35};
  if(o.regime==="趨勢市"){weights={"趨勢動量":0.5,"均值回歸":0.15,"多週期共振":0.35};}
  else if(o.regime==="盤整市"){weights={"趨勢動量":0.25,"均值回歸":0.45,"多週期共振":0.3};}
  var wsum=0,acc=0;
  dirModels.forEach(function(m){var w=weights[m.name]||0.3;acc+=m.vote*w;wsum+=w;});
  var ens=wsum>0?acc/wsum:0;
  o.ensemble=Math.round(ens*100);
  var posVotes=dirModels.filter(function(m){return m.vote>0.1;}).length;
  var negVotes=dirModels.filter(function(m){return m.vote<-0.1;}).length;
  o.posVotes=posVotes;o.negVotes=negVotes;o.dirModelCount=dirModels.length;
  /* 嚴格共識：|集成|≥50、至少 2 個模型同向、且零模型反對（中性不擋、反對就擋） */
  if(ens>=0.5&&posVotes>=2&&negVotes===0)o.dir="long";
  else if(ens<=-0.5&&negVotes>=2&&posVotes===0)o.dir="short";
  else o.dir="watch";
  var a=Math.abs(o.ensemble);
  o.grade=o.dir==="watch"?"—":a>=80?"S++":a>=70?"S+":a>=62?"S":a>=55?"A":"B";
  var atr=num(o.ATR);
  if(atr!=null&&atr>0){
    o.rangeLo=close-atr;o.rangeHi=close+atr; /* ±1 ATR 統計波動區間 */
    if(o.dir!=="watch"){
      var risk=1.2*atr,sgn=o.dir==="long"?1:-1;
      o.entryLo=close-0.3*atr;o.entryHi=close+0.3*atr;
      o.sl=close-sgn*risk;o.tp1=close+sgn*2*risk;o.tp2=close+sgn*3.5*risk;
    }
  }
  var regimeTxt=o.regime?("目前"+o.regime+"，"):"";
  if(o.dir==="long")o.conclusion=regimeTxt+"量化集成偏多（"+o.ensemble+"，"+posVotes+"/"+dirModels.length+" 模型同向），預測方向做多；倉位係數 ×"+(o.sizeFactor?o.sizeFactor.toFixed(2):"—")+"，單筆風險≤1%。";
  else if(o.dir==="short")o.conclusion=regimeTxt+"量化集成偏空（"+o.ensemble+"，"+negVotes+"/"+dirModels.length+" 模型同向），預測方向做空；倉位係數 ×"+(o.sizeFactor?o.sizeFactor.toFixed(2):"—")+"，單筆風險≤1%。";
  else o.conclusion=regimeTxt+"模型未達嚴格共識（集成 "+o.ensemble+"，多 "+posVotes+"／空 "+negVotes+"），只觀察不預測方向，等共識形成。";
  return o;
}
function voteBadge(m){
  if(!m)return '<span class="meta"><span>資料缺失</span></span>';
  if(m.vote==null)return "<b>"+esc2(m.regime||"制度")+"</b>";
  var v=m.vote,txt=v>0.1?"偏多":v<-0.1?"偏空":"中性";
  var col=v>0.1?"var(--long)":v<-0.1?"var(--short)":"var(--muted)";
  return '<b style="color:'+col+'">'+txt+" "+(v>=0?"+":"")+v.toFixed(2)+"</b>";
}
function mainSignalConflict(o){
  /* 只查加密標的：主面板現貨/合約任一同向合格才算一致；
     主面板已掃但無同向合格（含山寨/莊家/後台否決降觀察）=衝突。 */
  if(o.m!=="crypto"||o.dir==="watch")return null;
  var st=window.state; if(!st||!st.boards)return "unverified";
  var scanned=false,aligned=false;
  ["spot","perp"].forEach(function(m){
    var b=st.boards[m]; if(!b||!Array.isArray(b.items)||!b.items.length)return;
    scanned=true;
    b.items.forEach(function(i){ if(i.sym===o.name&&i.status===o.dir)aligned=true; });
  });
  if(!scanned)return "unverified";
  return aligned?null:"conflict";
}
function cardHtml(o){
  var chg=num(o.change),cls=chg==null?"":(chg>=0?"up":"down");
  var conflict=mainSignalConflict(o);
  var badge=o.dir==="long"?"量化偏多（非主訊號合格）":o.dir==="short"?"量化偏空（非主訊號合格）":"觀察";
  var dirCls=o.dir==="long"?"qualified-long":o.dir==="short"?"qualified-short":"";
  var lv="";
  if(conflict==="conflict"){
    lv='<div class="observe-note">⚠ 與主訊號不一致：主面板（現貨/合約，含山寨/莊家/後台否決）未給同向合格，依較嚴者準則本面板不給進場/止損/止盈價位，只當背景預測。</div>';
  }else if(o.sl!=null){
    lv='<div class="levels">'
      +'<div class="level"><div class="l">進場區</div><div class="v mono">'+fmtP(o.entryLo)+'–'+fmtP(o.entryHi)+'</div></div>'
      +'<div class="level sl"><div class="l">止損</div><div class="v mono">'+fmtP(o.sl)+'</div></div>'
      +'<div class="level tp"><div class="l">TP1（2R）</div><div class="v mono">'+fmtP(o.tp1)+'</div></div>'
      +'<div class="level tp"><div class="l">TP2（3.5R）</div><div class="v mono">'+fmtP(o.tp2)+'</div></div></div>';
  }else{
    lv='<div class="observe-note">未達量化嚴格共識（|集成|≥50 且模型同向），只觀察不給假價位。</div>';
  }
  var range=(o.rangeLo!=null)
    ?'<div class="meta"><span>預估波動區間（±1 ATR）<b>'+fmtP(o.rangeLo)+' – '+fmtP(o.rangeHi)+'</b></span>'
      +(o.regime?'<span>制度 <b>'+esc2(o.regime)+'</b></span>':"")
      +(o.sizeFactor?'<span>倉位係數 <b>×'+o.sizeFactor.toFixed(2)+'</b></span>':"")+"</div>":"";
  var modelRows=o.models.map(function(m){
    if(!m)return "";
    return '<div class="meta"><span>'+esc2(m.name)+" "+voteBadge(m)+"</span></div>"
      +'<div class="reason"><ul>'+m.notes.map(function(n){return "<li>"+esc2(n)+"</li>";}).join("")+"</ul></div>";
  }).join("");
  var ens=o.ensemble;
  return '<article class="card '+dirCls+'">'
    +'<div class="card-head"><div class="sym">'+esc2(o.name)+'<small>'+esc2(o.zh)+" · "+esc2(o.cls)+'</small></div>'
    +'<span class="badge '+(o.dir==="long"?"long":o.dir==="short"?"short":"watch")+'">'+badge+(o.grade!=="—"?" "+o.grade:"")+'</span>'
    +'<div class="pricebox"><div class="price mono">'+fmtP(num(o.close))+'</div>'
    +'<div class="chg mono '+cls+'">'+fmtPct(chg)+'</div></div></div>'
    +'<div class="score-row"><span>集成 '+(ens==null?"—":ens)+'</span>'
    +'<div class="score-bar"><i style="left:'+(ens==null?50:(ens>=0?50:50+ens/2))+'%;width:'+(ens==null?0:Math.abs(ens)/2)+'%;background:var(--'+(ens>=0?"long":"short")+')"></i><span class="zero"></span></div>'
    +'<span>'+(o.dir==="watch"?"觀察":o.dir==="long"?"偏多":"偏空")+'</span></div>'
    +'<div class="observe-note" style="text-align:left">'+esc2(o.conclusion||"")+(conflict==="unverified"&&o.m==="crypto"&&o.dir!=="watch"?" 主訊號尚未掃完核對，價位僅量化預測、非主訊號合格。":"")+"</div>"
    +lv+range
    +'<details class="analysis-fold"><summary>四模型投票明細</summary>'+modelRows+"</details>"
    +"</article>";
}
function render(){
  var box=el("quantCards"),meta=el("quantMeta");
  if(!box)return;
  if(!store.items){box.innerHTML='<div class="loading">量化模型計算中：抓取 TradingView 公開指標…</div>';return;}
  var items=store.items.filter(function(o){
    if(store.filter==="long"&&o.dir!=="long")return false;
    if(store.filter==="short"&&o.dir!=="short")return false;
    if(store.filter==="watch"&&o.dir!=="watch")return false;
    if(store.search){var q=store.search.toUpperCase();
      if((o.name+" "+o.zh+" "+o.cls).toUpperCase().indexOf(q)<0)return false;}
    return true;
  });
  var pages=Math.max(1,Math.ceil(items.length/PAGE));
  if(store.page>=pages)store.page=pages-1; if(store.page<0)store.page=0;
  var slice=items.slice(store.page*PAGE,store.page*PAGE+PAGE);
  box.innerHTML=slice.length?slice.map(cardHtml).join("")
    :'<div class="empty">沒有符合篩選的標的。</div>';
  var pi=el("quantPageInfo");if(pi)pi.textContent=(store.page+1)+" / "+pages+"（共 "+items.length+" 檔）";
  var longs=store.items.filter(function(o){return o.dir==="long";}).length;
  var shorts=store.items.filter(function(o){return o.dir==="short";}).length;
  var trendN=store.items.filter(function(o){return o.regime==="趨勢市";}).length;
  var rangeN=store.items.filter(function(o){return o.regime==="盤整市";}).length;
  if(meta&&store.error){meta.innerHTML='<div class="reco-empty"><div class="big">量化資料暫時讀不到</div>'+esc2(store.error)+'。fail-closed 不給預測。</div>';}
  else if(meta)meta.innerHTML='<div class="reco-empty" style="text-align:left">'
    +"量化集成掃描 "+store.items.length+" 檔跨資產標的：做多預測 <b>"+longs+"</b>、做空預測 <b>"+shorts+"</b>，其餘觀察。"
    +"市場制度：趨勢市 "+trendN+" 檔、盤整市 "+rangeN+" 檔。"
    +"<br>四模型：趨勢動量／均值回歸／波動制度（調權重與倉位係數）／多週期共振；嚴格共識才給方向與價位。"
    +"<br>數據：TradingView 公開 scanner，抓取於台灣時間 "+twTime(store.at)+"，可能延遲，CFD/外匯為指示性報價。"
    +"模型為公開規則集成，未經樣本外回測驗證勝率，預估區間為 ATR 統計波動範圍，不保證獲利。</div>";
  var cnt=el("cntQuant");if(cnt)cnt.textContent="多空 "+longs+"/"+shorts;
  var nav=el("navQuantCount");if(nav)nav.textContent=longs+shorts;
}
async function scanQuant(force){
  if(store.loading)return;
  if(!force&&store.items&&Date.now()-store.at<5*60000){render();return;}
  store.loading=true;render();
  try{
    var byMarket={},metaMap={};
    LIST.forEach(function(x){(byMarket[x.m]=byMarket[x.m]||[]).push(x);metaMap[x.s]=x;});
    var all=[];
    for(var m in byMarket){
      var rows=await tvScan(m,{symbols:{tickers:byMarket[m].map(function(x){return x.s;}),query:{types:[]}},columns:COLS});
      rows.forEach(function(r){
        var o={sym:r.s},d=r.d||[];
        COLS.forEach(function(c,i){o[c]=d[i];});
        var info=metaMap[r.s]||{};
        o.name=(o.name||r.s.split(":")[1]||r.s).replace(/USDT$/,"");
        o.zh=info.zh||o.description||"";o.cls=info.cls||"";o.m=info.m||""; /* 跨面板衝突檢查需市場欄位，舊版未帶入 */
        all.push(analyze(o));
      });
    }
    all.sort(function(a,b){return Math.abs(b.ensemble||0)-Math.abs(a.ensemble||0);});
    store.items=all;store.at=Date.now();store.error=null;
  }catch(e){
    var meta=el("quantMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">量化資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給預測，稍後切回量化頁籤自動重試。</div>';
    store.items=[];store.at=0;store.error=e.message;
  }
  store.loading=false;render();
}
function bind(){
  document.querySelectorAll("[data-quantfilter]").forEach(function(b){
    b.addEventListener("click",function(){
      store.filter=b.getAttribute("data-quantfilter");store.page=0;
      document.querySelectorAll("[data-quantfilter]").forEach(function(x){
        x.setAttribute("aria-pressed",x===b?"true":"false");});
      render();
    });
  });
  var s=el("quantSearchInput");
  if(s)s.addEventListener("input",function(){store.search=s.value;store.page=0;render();});
  var prev=el("quantPagePrev"),next=el("quantPageNext");
  if(prev)prev.addEventListener("click",function(){if(store.page>0){store.page--;render();window.scrollTo({top:0,behavior:"smooth"});}});
  if(next)next.addEventListener("click",function(){store.page++;render();window.scrollTo({top:0,behavior:"smooth"});});
}
bind();
window.scanQuant=scanQuant;
window.__quantAnalyze=analyze; window.__quantCardHtml=cardHtml; window.__quantMainConflict=mainSignalConflict; /* 供測試 */
})();
