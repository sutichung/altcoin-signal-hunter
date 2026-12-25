"use strict";
/* 量化交易專區預測
   跨資產（加密/指數/商品/外匯）四模型集成投票（3 個方向模型＋1 個波動狀態模型）：
   1 趨勢動量（EMA 排列 + 月動量） 2 均值回歸（RSI + 布林位置 + 隨機指標）
   3 波動率狀態（ATR% + ADX + 布林寬度 → 趨勢/盤整分類與波動目標倉位係數）
   4 多週期共振（日線/4H/週線綜合評級一致性）
   嚴格共識才給方向：|集成票|≥0.5（顯示 |集成|≥50）且至少 2 個方向模型同向、零模型反對，否則只觀察不給假價位。
   資料：TradingView 公開 scanner（瀏覽器直連），可能延遲、CFD/外匯為指示性報價。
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
function num(v){return (typeof v==="number"&&Number.isFinite(v))?v:null;}
function pos(v){var n=num(v);return n!=null&&n>0?n:null;}
function ranged(v,lo,hi){var n=num(v);return n!=null&&n>=lo&&n<=hi?n:null;}
function clamp(v,a,b){return Math.max(a,Math.min(b,v));}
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
async function tvScan(market,body){
  var ctl=new AbortController();var to=setTimeout(function(){ctl.abort();},12000);
  var r;try{r=await fetch("https://scanner.tradingview.com/"+market+"/scan",{method:"POST",signal:ctl.signal,
    headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});}finally{clearTimeout(to);}
  if(!r.ok)throw new Error("TradingView scanner HTTP "+r.status);
  var j=await r.json();return (j&&Array.isArray(j.data))?j.data.filter(function(x){return x&&typeof x.s==="string"&&Array.isArray(x.d)&&x.d.length===COLS.length;}):[];
}
/* 四模型：每模型回傳 vote -1~1（正=偏多）與說明；缺資料回傳 null（不投票） */
function modelTrend(o){
  var c=pos(o.close),e20=pos(o.EMA20),e50=pos(o.EMA50),e200=pos(o.EMA200),p1m=ranged(o["Perf.1M"],-100,1000);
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
  var c=pos(o.close),rsi=ranged(o.RSI,0,100),bu=pos(o["BB.upper"]),bl=pos(o["BB.lower"]),k=ranged(o["Stoch.K"],0,100);
  if(c==null||rsi==null)return null;
  var v=0,notes=[];
  if(rsi>=75){v-=0.5;notes.push("RSI "+rsi.toFixed(0)+" 極端過熱，回歸壓力");}
  else if(rsi>=65){v-=0.25;notes.push("RSI "+rsi.toFixed(0)+" 偏熱");}
  else if(rsi<=25){v+=0.5;notes.push("RSI "+rsi.toFixed(0)+" 極端超賣，反彈機會");}
  else if(rsi<=35){v+=0.25;notes.push("RSI "+rsi.toFixed(0)+" 偏冷");}
  else notes.push("RSI "+rsi.toFixed(0)+" 中性區");
  if(bu!=null&&bl!=null&&bu>bl){
    var bbPos=(c-bl)/(bu-bl);
    if(bbPos>=0.95){v-=0.3;notes.push("貼布林上軌（位置 "+bbPos.toFixed(2)+"），追高風險");}
    else if(bbPos<=0.05){v+=0.3;notes.push("貼布林下軌（位置 "+bbPos.toFixed(2)+"），殺低風險");}
    else notes.push("布林位置 "+bbPos.toFixed(2));
    o.bbPos=bbPos;
  }
  if(k!=null){if(k>=85){v-=0.2;notes.push("隨機指標 K "+k.toFixed(0)+" 超買");}
    else if(k<=15){v+=0.2;notes.push("隨機指標 K "+k.toFixed(0)+" 超賣");}}
  return {name:"均值回歸",vote:clamp(v,-1,1),notes:notes};
}
function modelVolRegime(o){
  var c=pos(o.close),atr=pos(o.ATR),adx=ranged(o.ADX,0,100),bu=pos(o["BB.upper"]),bl=pos(o["BB.lower"]);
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
  /* 波動狀態本身不判方向，只調權重：趨勢市放大動量、盤整市放大回歸（在集成時用） */
  return {name:"波動狀態",vote:null,regime:regime,notes:notes};
}
function modelMtf(o){
  var d=ranged(o["Recommend.All"],-1,1),h4=ranged(o["Recommend.All|240"],-1,1),w=ranged(o["Recommend.All|1W"],-1,1);
  if(d==null&&h4==null&&w==null)return null;
  var vals=[d,h4,w].filter(function(x){return x!=null;});
  var avg=vals.reduce(function(a,b){return a+b;},0)/vals.length;
  var agree=vals.filter(function(x){return Math.sign(x)===Math.sign(avg)&&Math.abs(x)>0.1;}).length;
  var notes=["日線 "+(d==null?"—":d.toFixed(2))+"／4H "+(h4==null?"—":h4.toFixed(2))+"／週線 "+(w==null?"—":w.toFixed(2)),
             agree+"/"+vals.length+" 週期同向"];
  return {name:"多週期共振",vote:clamp(avg,-1,1),notes:notes,agree:agree,total:vals.length};
}
function analyze(o){
  var close=pos(o.close);
  o.models=[modelTrend(o),modelMeanRev(o),modelVolRegime(o),modelMtf(o)];
  var dirModels=o.models.filter(function(m){return m&&m.vote!=null;});
  if(close==null||dirModels.length<2){
    o.ensemble=null;o.dir="watch";o.grade="—";
    o.conclusion="關鍵指標缺失，fail-closed 只觀察，不給預測方向與價位。";
    return o;
  }
  /* 集成權重依波動狀態調整：趨勢市動量權重高、盤整市回歸權重高 */
  var weights={"趨勢動量":0.4,"均值回歸":0.25,"多週期共振":0.35};
  if(o.regime==="趨勢市"){weights={"趨勢動量":0.5,"均值回歸":0.15,"多週期共振":0.35};}
  else if(o.regime==="盤整市"){weights={"趨勢動量":0.25,"均值回歸":0.45,"多週期共振":0.3};}
  var wsum=0,acc=0;
  dirModels.forEach(function(m){var w=weights[m.name]||0.3;acc+=m.vote*w;wsum+=w;});
  var ens=wsum>0?acc/wsum:0;
  o.ensemble=Math.trunc(ens*100); /* 向零截斷：0.496 不顯示50假裝過|集成|≥50 */
  var posVotes=dirModels.filter(function(m){return m.vote>0.1;}).length;
  var negVotes=dirModels.filter(function(m){return m.vote<-0.1;}).length;
  o.posVotes=posVotes;o.negVotes=negVotes;o.dirModelCount=dirModels.length;
  /* 嚴格共識：|集成|≥50、至少 2 個模型同向、且零模型反對（中性不擋、反對就擋） */
  if(ens>=0.5&&posVotes>=2&&negVotes===0)o.dir="long";
  else if(ens<=-0.5&&negVotes>=2&&posVotes===0)o.dir="short";
  else o.dir="watch";
  var a=Math.abs(o.ensemble);
  o.grade=o.dir==="watch"?"—":a>=80?"S++":a>=70?"S+":a>=62?"S":a>=55?"A":"B";
  var atr=pos(o.ATR);
  o.entryLo=o.entryHi=o.sl=o.tp1=o.tp2=null;
  if(atr!=null){
    o.rangeLo=close-atr>0?close-atr:null;
    o.rangeHi=close+atr;
    if(o.dir!=="watch"){
      var risk=1.2*atr,sgn=o.dir==="long"?1:-1;
      var entryLo=close-0.3*atr,entryHi=close+0.3*atr;
      var sl=close-sgn*risk,tp1=close+sgn*2*risk,tp2=close+sgn*3.5*risk;
      var levelsOk=[entryLo,entryHi,sl,tp1,tp2].every(function(v){return pos(v)!=null;})
        &&entryLo<=entryHi
        &&(o.dir==="long"?(sl<entryLo&&tp1>entryHi&&tp2>tp1)
                         :(sl>entryHi&&tp1<entryLo&&tp2<tp1));
      if(levelsOk){o.entryLo=entryLo;o.entryHi=entryHi;o.sl=sl;o.tp1=tp1;o.tp2=tp2;}
      else{o.dir="watch";o.grade="—";o.downgradeReason="ATR 價位不合理（止損/進場區非正或順序異常），fail-closed 降觀察不給價位";}
    }
  } else if(o.dir!=="watch"){
    o.dir="watch";o.grade="—";o.downgradeReason="ATR 缺失，無法定止損/止盈，fail-closed 降觀察不給價位";
  }
  var regimeTxt=o.regime?("目前"+o.regime+"，"):"";
  if(o.dir==="long")o.conclusion=regimeTxt+"量化集成偏多（"+o.ensemble+"，"+posVotes+"/"+dirModels.length+" 模型同向），預測方向做多；量化診斷非合格訊號，等主引擎合格才做、不追價；失效：收盤跌破止損即作廢。倉位係數 ×"+(o.sizeFactor?o.sizeFactor.toFixed(2):"—")+"，單筆風險≤1%。";
  else if(o.dir==="short")o.conclusion=regimeTxt+"量化集成偏空（"+o.ensemble+"，"+negVotes+"/"+dirModels.length+" 模型同向），預測方向做空；量化診斷非合格訊號，等主引擎合格才做、不追空；失效：收盤站上止損即作廢。倉位係數 ×"+(o.sizeFactor?o.sizeFactor.toFixed(2):"—")+"，單筆風險≤1%。";
  else o.conclusion=regimeTxt+(o.downgradeReason?o.downgradeReason+"（集成 "+o.ensemble+"），只觀察不預測方向。"
    :"模型未達嚴格共識（集成 "+o.ensemble+"，多 "+posVotes+"／空 "+negVotes+"），只觀察不預測方向，等共識形成。");
  return o;
}
function voteBadge(m){
  if(!m)return '<span class="meta"><span>資料缺失</span></span>';
  if(m.vote==null)return "<b>"+esc2(m.regime||"狀態")+"</b>";
  var v=m.vote,txt=v>0.1?"偏多":v<-0.1?"偏空":"中性";
  var col=v>0.1?"var(--long)":v<-0.1?"var(--short)":"var(--muted)";
  return '<b style="color:'+col+'">'+txt+" "+(Number(v.toFixed(2))===0?"0.00":(v>=0?"+":"")+v.toFixed(2))+"</b>";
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
    b.items.forEach(function(i){
      var levels=[i.entryLow,i.entryHigh,i.sl,i.tp1,i.tp2];
      if(i.sym===o.name&&i.status===o.dir
          &&typeof i.analyzedAt==="number"&&Number.isFinite(i.analyzedAt)
          &&i.analyzedAt<=Date.now()+60000&&Date.now()-i.analyzedAt<=600000
          /* 主訊號分數未達門檻/costR 超標卻掛合格＝不一致，不算同向背書
             （欄位存在時驗，與 isCryptoQualified 同口徑） */
          &&(typeof i.threshold!=="number"||!Number.isFinite(i.threshold)
            ||(i.threshold>=35&&i.threshold<=100
              &&typeof i.score==="number"&&Number.isFinite(i.score)
              &&Math.abs(i.score)>=i.threshold))
          &&(typeof i.costR!=="number"||!Number.isFinite(i.costR)
            ||(i.costR>0&&i.costR<=0.15))
          /* 否決標記與合格並存不算同向背書（與 isCryptoQualified 同口徑，嚴者勝） */
          &&!(i.conflicts&&i.conflicts.length)&&!i.watchReason
          &&!i.altcoinGuard&&!i.backendGuard&&!i.tradeGate
          &&!(i.market==="spot"&&i.status==="short")
          &&!(Array.isArray(i.tradeExchanges)&&!i.tradeExchanges.length)
          &&!((i.status==="long"&&(i.mmPhaseCode==="suspected_distribution"||i.mmPhaseCode==="suspected_long_squeeze_distribution"))
            ||(i.status==="short"&&(i.mmPhaseCode==="suspected_accumulation"||i.mmPhaseCode==="suspected_short_squeeze")))
          &&(i.dir==null||i.dir===(i.status==="long"?1:-1))
          &&!(i.volatile===true&&(typeof i.costR!=="number"||!Number.isFinite(i.costR)||i.costR>0.10))
          &&!(i.maxCostR!=null&&(typeof i.maxCostR!=="number"||!Number.isFinite(i.maxCostR)||i.maxCostR<=0
            ||typeof i.costR!=="number"||!Number.isFinite(i.costR)||i.costR>i.maxCostR))
          &&levels.every(function(v){return pos(v)!=null;})
          &&i.entryLow<=i.entryHigh
          &&(i.status==="long"?(i.sl<i.entryLow&&i.tp1>i.entryHigh&&i.tp2>i.tp1)
                              :(i.sl>i.entryHigh&&i.tp1<i.entryLow&&i.tp2<i.tp1)))aligned=true;
    });
  });
  if(!scanned)return "unverified";
  return aligned?null:"conflict";
}
function staleAt(at,now){var n=typeof now==="number"&&Number.isFinite(now)?now:Date.now();
  return typeof at!=="number"||!Number.isFinite(at)||at<=0||at>n+60000||n-at>15*60000;}
function cardHtml(o,at){
  if(!o||typeof o!=="object")o={};
  var chg=ranged(o.change,-100,10000),cls=chg==null?"":(chg>=0?"up":"down");
  var stale=staleAt(at);
  /* 渲染層重驗：方向與集成/價位幾何不一致（倒置計畫/分數反向）降觀察，
     不掛偏多偏空徽章與價位（嚴者勝，不信單一 dir 欄位） */
  var lvOk=[o.entryLo,o.entryHi,o.sl,o.tp1,o.tp2].every(function(v){return pos(v)!=null;})
    &&o.entryLo<=o.entryHi
    &&(o.dir==="long"?(o.sl<o.entryLo&&o.tp1>o.entryHi&&o.tp2>o.tp1)
      :o.dir==="short"?(o.sl>o.entryHi&&o.tp1<o.entryLo&&o.tp2<o.tp1):false);
  var ensOk=(o.dir==="long"&&num(o.ensemble)!=null&&o.ensemble>=50)
    ||(o.dir==="short"&&num(o.ensemble)!=null&&o.ensemble<=-50);
  var effDir=(!stale&&lvOk&&ensOk)?o.dir:"watch";
  var conflict=stale?null:mainSignalConflict(o);
  var badge=stale?"觀察（資料過舊）":effDir==="long"?"量化偏多（非主訊號合格）":effDir==="short"?"量化偏空（非主訊號合格）":"觀察";
  var dirCls=effDir==="long"?"qualified-long":effDir==="short"?"qualified-short":"";
  var lv="";
  if(stale){
    lv='<div class="observe-note">資料過舊或時間異常：原量化方向與價位已降為觀察，不顯示舊價位，切回量化分頁重掃後再判斷。</div>';
  }else if(conflict==="conflict"){
    lv='<div class="observe-note">⚠ 與主訊號不一致：主面板（現貨/合約，含山寨/莊家/後台否決）未給同向合格，依較嚴者準則本面板不給進場/止損/止盈價位，只當背景預測。</div>';
  }else if(effDir!=="watch"&&o.sl!=null){
    lv='<div class="levels">'
      +'<div class="level"><div class="l">進場區</div><div class="v mono">'+fmtP(o.entryLo)+'–'+fmtP(o.entryHi)+'</div></div>'
      +'<div class="level sl"><div class="l">止損</div><div class="v mono">'+fmtP(o.sl)+'</div></div>'
      +'<div class="level tp"><div class="l">TP1（2R）</div><div class="v mono">'+fmtP(o.tp1)+'</div></div>'
      +'<div class="level tp"><div class="l">TP2（3.5R）</div><div class="v mono">'+fmtP(o.tp2)+'</div></div></div>';
  }else{
    lv='<div class="observe-note">未達量化嚴格共識（|集成|≥50 且模型同向），只觀察不給假價位。</div>';
  }
  var range=(!stale&&(o.rangeLo!=null||o.rangeHi!=null))
    ?'<div class="meta mono"><span>預估波動區間（±1 ATR）<b>'+fmtP(o.rangeLo)+' – '+fmtP(o.rangeHi)+'</b></span>'
      +(o.regime?'<span>狀態 <b>'+esc2(o.regime)+'</b></span>':"")
      +(typeof o.sizeFactor==="number"&&Number.isFinite(o.sizeFactor)?'<span>倉位係數 <b>×'+o.sizeFactor.toFixed(2)+'</b></span>':"")+"</div>":"";
  var modelRows=(Array.isArray(o.models)?o.models:[]).map(function(m){
    if(!m||typeof m!=="object")return "";
    return '<div class="meta"><span>'+esc2(m.name)+" "+voteBadge(m)+"</span></div>"
      +'<div class="reason"><ul>'+(Array.isArray(m.notes)?m.notes:[]).map(function(n){return "<li>"+esc2(n)+"</li>";}).join("")+"</ul></div>";
  }).join("");
  var ens=(typeof o.ensemble==="number"&&Number.isFinite(o.ensemble)&&o.ensemble>=-100&&o.ensemble<=100)?o.ensemble:null;
  var showLv=!stale&&conflict!=="conflict"&&effDir!=="watch";
  var sub=showLv?"進場區 "+fmtP(o.entryLo)+"–"+fmtP(o.entryHi)+" · 止損 "+fmtP(o.sl)+" · TP1 "+fmtP(o.tp1)+" · 集成 "+(ens==null?"—":ens)
    :"集成 "+(ens==null?"—":ens)+" · "+(stale?"資料過舊，只觀察":conflict==="conflict"?"與主訊號不一致，不給價位":"未達嚴格共識，只觀察");
  return '<details class="card sig-row '+dirCls+'"><summary class="sig-head">'
    +'<span class="sig-l1"><h3 class="sym">'+esc2(o.name)+'</h3>'
    +'<span class="sig-status badge '+(effDir==="long"?"long up":effDir==="short"?"short down":"watch muted-txt")+'">'+badge+(effDir!=="watch"&&!stale&&o.grade!=="—"&&["S++","S+","S","A","B"].indexOf(o.grade)>=0?" "+o.grade:"")+'</span>'
    +'<span class="price mono">'+fmtP(num(o.close))+'</span>'
    +'<span class="chg mono '+cls+'">'+fmtPct(chg)+'</span></span>'
    +'<span class="sig-l2 mono">'+esc2(sub)+'</span></summary><div class="sig-detail"><div class="sig-src">'+esc2(o.zh)+" · "+esc2(o.cls)+'</div>'
    +'<div class="score-row mono"><span>集成 '+(ens==null?"—":ens)+'</span>'
    +'<div class="score-bar" aria-hidden="true"><i style="left:'+(ens==null?50:(ens>=0?50:50+ens/2))+'%;width:'+(ens==null?0:Math.abs(ens)/2)+'%;background:var(--'+(ens>=0?"long":"short")+')"></i><span class="zero"></span></div>'
    +'<span>'+(stale?"觀察（舊資料）":effDir==="watch"?"觀察":effDir==="long"?"偏多":"偏空")+'</span></div>'
    +'<div class="observe-note">'+esc2(stale?"資料過舊：原量化結論已降為觀察，不作方向依據，切回量化分頁重掃後再判斷。":effDir==="watch"&&o.dir!=="watch"?"方向與集成/價位不一致，fail-closed 降觀察，不給價位。":(o.conclusion||""))+(conflict==="unverified"&&o.m==="crypto"&&effDir!=="watch"?" 主訊號尚未掃完核對，價位僅量化預測、非主訊號合格。":"")+"</div>"
    +lv+range
    +'<details class="analysis-fold"><summary>四模型投票明細<span class="sr-only">（'+esc2(o.name)+'）</span></summary>'+modelRows+"</details>"
    +"</div></details>";
}
function render(){
  var box=el("quantCards"),meta=el("quantMeta");
  if(!box)return;
  /* 無障礙二審：卡片重建保留焦點序位與已展開明細 */
  var focusIdx=window.__dhA11y?window.__dhA11y.cap(box):-1,openIdx=[];
  if(box.querySelectorAll)box.querySelectorAll("details").forEach(function(d,i){if(d.open)openIdx.push(i);});
  function restoreFocus(){
    if(!box.querySelectorAll)return;
    box.querySelectorAll("details").forEach(function(d,i){if(openIdx.indexOf(i)>=0)d.open=true;});
    if(window.__dhA11y)window.__dhA11y.res(box,focusIdx);
  }
  if(!store.items){box.innerHTML='<div class="loading">量化模型計算中：抓取 TradingView 公開指標…</div>';restoreFocus();return;}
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
  box.innerHTML=slice.length?slice.map(function(o){return cardHtml(o,store.at);}).join("")
    :'<div class="empty">沒有符合篩選的標的。</div>';
  restoreFocus();
  var pi=el("quantPageInfo");if(pi){if(pi.setAttribute&&(!pi.getAttribute||!pi.getAttribute("role")))pi.setAttribute("role","status");
    var piTxt=(store.page+1)+" / "+pages+"（共 "+items.length+" 檔）";
    if(pi.textContent!==piTxt)pi.textContent=piTxt;} /* 值沒變不重設，避免 live region 洗版 */
  var pv=el("quantPagePrev"),nx=el("quantPageNext");if(pv)pv.disabled=store.page<=0;if(nx)nx.disabled=store.page>=pages-1;
  var qStale=staleAt(store.at);
  var longs=qStale?0:store.items.filter(function(o){return o.dir==="long";}).length;
  var shorts=qStale?0:store.items.filter(function(o){return o.dir==="short";}).length;
  var trendN=store.items.filter(function(o){return o.regime==="趨勢市";}).length;
  var rangeN=store.items.filter(function(o){return o.regime==="盤整市";}).length;
  if(meta&&store.error&&!store.items.length){meta.innerHTML='<div class="reco-empty"><div class="big">量化資料暫時讀不到</div>'+esc2(store.error)+'fail-closed 不給預測。</div>';}
  else if(meta)meta.innerHTML=(store.error?'<div class="observe-note">⚠ 部分資料缺失：'+esc2(store.error)+'其餘標的照常判讀，缺失者不補假。</div>':"")+'<div class="reco-empty" style="text-align:left">'
    +"量化集成掃描 "+store.items.length+" 檔跨資產標的：做多預測 <b>"+longs+"</b>、做空預測 <b>"+shorts+"</b>，其餘觀察。"
    +"市場狀態：趨勢市 "+trendN+" 檔、盤整市 "+rangeN+" 檔。"
    +"<br>四模型：趨勢動量／均值回歸／波動狀態（調權重與倉位係數）／多週期共振；嚴格共識才給方向與價位。"
    +"<br>資料：TradingView 公開 scanner，抓取於台灣時間 "+twTime(store.at)+"，可能延遲，CFD/外匯為指示性報價，休市市場為最後報價。"
    +(staleAt(store.at)?"⚠ 資料過舊：方向與價位已降為觀察，切回本頁重掃。":"")
    +"模型為公開規則集成，未經樣本外回測驗證勝率，預估區間為 ATR 統計波動範圍，非投資建議、不保證獲利；含槓桿標的可能損失全部本金。</div>";
}
async function scanQuant(force){
  if(store.loading)return;
  if(!force&&store.items&&store.at<=Date.now()+60000&&Date.now()-store.at<5*60000){render();return;}
  store.loading=true;render();
  try{
    var byMarket={},metaMap={};
    LIST.forEach(function(x){(byMarket[x.m]=byMarket[x.m]||[]).push(x);metaMap[x.s]=x;});
    var all=[],seen={},errors=[];
    for(var m in byMarket){
      var rows;
      try{rows=await tvScan(m,{symbols:{tickers:byMarket[m].map(function(x){return x.s;}),query:{types:[]}},columns:COLS});}
      catch(e){errors.push(m+" 市場讀取失敗（"+e.message+"）");continue;}
      rows.forEach(function(r){
        if(!r||seen[r.s]||!metaMap[r.s])return; /* 未請求標的不混入（防衝突檢查被繞過） */
        seen[r.s]=1;
        var o={sym:r.s},d=r.d||[];
        COLS.forEach(function(c,i){o[c]=d[i];});
        var info=metaMap[r.s]||{};
        o.name=((typeof o.name==="string"&&o.name.trim())?o.name:(r.s.split(":")[1]||r.s)).replace(/USDT$/,"");
        o.zh=info.zh||o.description||"";o.cls=info.cls||"";o.m=info.m||""; /* 跨面板衝突檢查需市場欄位，舊版未帶入 */
        all.push(analyze(o));
      });
    }
    if(!all.length)throw new Error(errors.join("；")||"無任何標的資料");
    all.sort(function(a,b){return Math.abs(b.ensemble||0)-Math.abs(a.ensemble||0);});
    store.items=all;store.at=Date.now();
    var missing=LIST.length-all.length;
    store.error=(errors.length?errors.join("；")+"。":"")
      +(missing>0?"缺 "+missing+" 檔標的資料，該等標的不給預測。":"")||null;
  }catch(e){
    var meta=el("quantMeta");
    if(meta)meta.innerHTML='<div class="reco-empty"><div class="big">量化資料暫時讀不到</div>'+esc2(e.message)+'。fail-closed 不給預測，稍後切回量化分頁自動重試。</div>';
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
  if(prev)prev.addEventListener("click",function(){if(store.page>0){store.page--;render();window.scrollTo({top:0,behavior:(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)?"auto":"smooth"});}});
  if(next)next.addEventListener("click",function(){store.page++;render();window.scrollTo({top:0,behavior:(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)?"auto":"smooth"});});
}
bind();
if(document.addEventListener)document.addEventListener("visibilitychange",function(){
  var v=el("quantView");
  if(!document.hidden&&v&&!v.hidden)scanQuant(false); /* 回前景重掃/重判過期，舊價位不掛著 */
});
window.scanQuant=scanQuant;
window.__quantAnalyze=analyze; window.__quantCardHtml=cardHtml; window.__quantMainConflict=mainSignalConflict; /* 供測試 */
})();
