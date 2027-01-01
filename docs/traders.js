"use strict";
/* 即時頂尖交易員專區：下列公開來源（瀏覽器直連，90 秒自動更新；非全部交易所）
   Binance：頂尖交易員持倉多空比＋頂尖帳戶比＋全體（散戶）帳戶比
   Gate：頂尖交易員持倉量比（top_lsr_size）＋全體帳戶比＋主動買賣比
   Bitget：持倉多空比＋帳戶多空比（全體，非頂尖專屬，誠實標示）
   OKX：全體多空帳戶比＋主動買賣量比＋跟單頂尖交易員榜（個人）
   Hyperliquid：近月 PnL 頂尖地址（後台快照）＋即時倉位直查（個人，即時）
   Bybit：全體帳戶比（區域封鎖時誠實標示讀不到）
   MEXC：無公開多空/頂尖資料，誠實標示，不造假。
   結論只給方向參考，不加分、不放寬訊號門檻、不保證獲利；跟單≠穩賺。 */
(function(){
var COINS=["BTC","ETH","SOL","XRP","DOGE","ADA","LINK","AVAX","BNB","LTC","NEAR","SUI"];
var store={coins:null,at:0,loading:false,filter:"all",search:"",okxLead:null,leadAt:0,hl:null,hlAt:0,failedAt:0,exStatus:{}};
function el(id){return document.getElementById(id);}
function esc(s){return (typeof s==="string"?s:typeof s==="number"&&Number.isFinite(s)?String(s):"").replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];});}
function pct(v){if(typeof v!=="number"||!Number.isFinite(v))return "—";var t=v.toFixed(1);return (Number(t)===0?"0.0":t)+"%";}
function signedPct(v,d){if(typeof v!=="number"||!Number.isFinite(v))return "—";var t=v.toFixed(d==null?1:d);
 return (Number(t)===0?(0).toFixed(d==null?1:d):(v>=0?"+":"")+t)+"%";}
function fin(v){return typeof v==="number"&&Number.isFinite(v)?v:null;}
function apiNum(v){if(typeof v==="number")return Number.isFinite(v)?v:null;
 if(typeof v!=="string"||!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim()))return null;
 var n=Number(v);return Number.isFinite(n)?n:null;}
function pct01(v){var n=apiNum(v);return n!=null&&n>=0&&n<=1?n*100:null;}
function ratioToLongPct(r){var n=apiNum(r);return n==null||n<=0?null:n/(1+n)*100;}
function freshTs(v,maxAge){var n=apiNum(v),now=Date.now();
 return n!=null&&n>0&&n<=now+60000&&now-n<=maxAge?n:null;}
function twTime(ts){try{if(typeof ts!=="number"||!Number.isFinite(ts)||ts<=0||ts>8640000000000000)return "";return new Date(ts).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false, hourCycle: "h23",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});}catch(e){return"";}}
function money(v){if(typeof v!=="number"||!Number.isFinite(v))return"—";var a=Math.abs(v),s=v<0&&a>=0.5?"-":"";
 if(a>=1e8)return s+"$"+(a/1e8).toFixed(2)+"億";
 if(a>=1e4){var t=(a/1e4).toFixed(1);return Number(t)>=10000?s+"$"+(a/1e8).toFixed(2)+"億":s+"$"+t+"萬";}
 var t0=a.toFixed(0);return Number(t0)>=10000?s+"$1.0萬":s+"$"+t0;}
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

async function getJSON(url,opts){
 var urls=[url];
 if(url.indexOf("https://www.okx.com")===0)urls.push(url.replace("https://www.okx.com","https://openapi.okx.com"));
 if(url.indexOf("https://fapi.binance.com")===0)urls.push(url.replace("https://fapi.binance.com","https://www.binance.com"));
 var lastErr;
 for(var i=0;i<urls.length;i++){
  var ctrl=new AbortController();var t=setTimeout(function(){ctrl.abort();},9000);
  try{var r=await fetch(urls[i],Object.assign({signal:ctrl.signal},opts||{}));
   if(!r.ok)throw new Error("HTTP "+r.status);return await r.json();}
  catch(e){lastErr=e;}finally{clearTimeout(t);}
 }
 throw lastErr;
}
async function pool(jobs,n){
 var i=0;async function worker(){while(i<jobs.length){var j=jobs[i++];try{await j();}catch(e){}}}
 var ws=[];for(var k=0;k<Math.min(n,jobs.length);k++)ws.push(worker());
 await Promise.all(ws);
}
/* 回傳 {topLong,allLong,taker,note}，缺欄 null */
function blankCoin(sym){return{sym:sym,ex:{},consensus:null};}
async function fetchCoin(c){
 var sym=c.sym,jobs=[];
 jobs.push(async function(){ /* Binance 頂尖持倉＋全體（分開抓，一邊失敗保留另一邊） */
  var d={topLong:null,allLong:null,chg6h:null,ts:null},got=false;
  try{var top=await getJSON("https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol="+sym+"USDT&period=1h&limit=7");
   var last=Array.isArray(top)?top[top.length-1]:null,first=Array.isArray(top)?top[0]:null;
   var firstRatio=first?apiNum(first.longShortRatio):null,lastRatio=last?apiNum(last.longShortRatio):null;
   var pairOk=function(r){var la=pct01(r&&r.longAccount),sa=pct01(r&&r.shortAccount);
     return la!=null&&sa!=null&&Math.abs(la+sa-100)<=1;};
   if(last&&freshTs(last.timestamp,2*3600000)!=null&&pairOk(last)){d.topLong=pct01(last.longAccount);d.ts=apiNum(last.timestamp);got=d.topLong!=null;}
   var gapH=(first&&last)?(apiNum(last.timestamp)-apiNum(first.timestamp))/3600000:null;
   if(d.topLong!=null&&pairOk(first)&&firstRatio!=null&&firstRatio>0&&lastRatio!=null&&lastRatio>0
       &&gapH!=null&&gapH>=5&&gapH<=7)d.chg6h=(lastRatio/firstRatio-1)*100;
  }catch(e){}
  try{var g=await getJSON("https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol="+sym+"USDT&period=1h&limit=1");
   var gl=Array.isArray(g)?g[g.length-1]:null;
   if(gl&&freshTs(gl.timestamp,2*3600000)!=null&&pairOk(gl)){d.allLong=pct01(gl.longAccount);got=got||d.allLong!=null;}
  }catch(e){}
  if(!got)throw new Error("Binance empty");
  c.ex.Binance=d;
 });
 jobs.push(async function(){ /* Gate 頂尖持倉量 */
  var rows=await getJSON("https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract="+sym+"_USDT&interval=1h&limit=1");
  var r=Array.isArray(rows)?rows[rows.length-1]:null;if(!r)throw new Error("empty");
  var gateTs=apiNum(r.time)==null?null:apiNum(r.time)*1000;
  var gateFresh=freshTs(gateTs,2*3600000)!=null;
  var gateD={topLong:gateFresh?ratioToLongPct(r.top_lsr_size):null,
    allLong:gateFresh?ratioToLongPct(r.lsr_account):null,
    taker:gateFresh&&apiNum(r.lsr_taker)!=null&&apiNum(r.lsr_taker)>=0?apiNum(r.lsr_taker):null,
    ts:gateTs};
  if(gateD.topLong==null&&gateD.allLong==null&&gateD.taker==null)throw new Error("Gate empty");
  c.ex.Gate=gateD;
 });
 jobs.push(async function(){ /* Bitget 持倉＋帳戶（全體，分開抓保留部分成功） */
  var d={topLong:null,posLong:null,allLong:null,ts:null};
  try{var p=await getJSON("https://api.bitget.com/api/v2/mix/market/position-long-short?symbol="+sym+"USDT&productType=USDT-FUTURES&period=1H");
   var pl=p.code==="00000"?(p.data||[]).slice(-1)[0]:null;
   if(pl&&freshTs(pl.ts,2*3600000)!=null){var plL=pct01(pl.longPositionRatio),plS=pct01(pl.shortPositionRatio);
     if(plL!=null&&(plS==null||Math.abs(plL+plS-100)<=1)){d.posLong=plL;d.ts=apiNum(pl.ts);}}
  }catch(e){}
  try{var a=await getJSON("https://api.bitget.com/api/v2/mix/market/account-long-short?symbol="+sym+"USDT&productType=USDT-FUTURES&period=1H");
   var al=a.code==="00000"?(a.data||[]).slice(-1)[0]:null;
   if(al&&freshTs(al.ts,2*3600000)!=null){var alL=pct01(al.longAccountRatio),alS=pct01(al.shortAccountRatio);
     if(alL!=null&&(alS==null||Math.abs(alL+alS-100)<=1))d.allLong=alL;}
  }catch(e){}
  if(d.posLong==null&&d.allLong==null)throw new Error("Bitget empty");
  c.ex.Bitget=d;
 });
 jobs.push(async function(){ /* OKX 全體帳戶比＋主動買賣量 */
  var j=await getJSON("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy="+sym+"&period=1H");
  if(!j||j.code!=="0")throw new Error("OKX code "+(j&&j.code));
  var v=apiNum((j.data||[])[0]&&j.data[0][1]);
  var taker=null;
  try{var tv=await getJSON("https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy="+sym+"&instType=CONTRACTS&period=1H");
   if(!tv||tv.code!=="0")throw new Error("OKX code "+(tv&&tv.code));
   var row=(tv.data||[])[1]||(tv.data||[])[0];
   /* OKX taker-volume 列=[ts,sellVol,buyVol]（sell 在前）；原本反了，主動買賣比方向全反 */
   var sellVol=row?apiNum(row[1]):null,buyVol=row?apiNum(row[2]):null;
   if(row&&freshTs(row[0],2*3600000)!=null&&buyVol!=null&&sellVol!=null&&buyVol>=0&&sellVol>0)
     taker=buyVol/sellVol;}catch(e){}
  if(v==null||v<=0||freshTs(j.data[0][0],2*3600000)==null)throw new Error("empty");
  c.ex.OKX={topLong:null,allLong:ratioToLongPct(v),taker:taker,ts:apiNum(j.data[0][0])};
 });
 jobs.push(async function(){ /* Bybit 全體帳戶比：手機瀏覽器直連官方雙網域
   api.bybit.com 主網域＋api.bytick.com 官方備用（Bybit Integration Guidance 明列兩者皆可用）。
   後端伺服器出口在限制地區（美/陸 IP 官方明訂 403）兩網域同被 CloudFront 擋；
   台灣不在 Bybit 服務限制名單，使用者手機台灣 IP 直連有機會通（仍受 CORS 政策影響，
   讀不到就誠實標示，不用代理/VPN 繞）。 */
  var hosts=["https://api.bybit.com","https://api.bytick.com"],j=null,used=null;
  for(var h=0;h<hosts.length;h++){
   try{j=await getJSON(hosts[h]+"/v5/market/account-ratio?category=linear&symbol="+sym+"USDT&period=1h&limit=1");
    used=hosts[h];break;}catch(e){}
  }
  if(j&&j.retCode!==0)throw new Error("Bybit retCode "+j.retCode);
  var r=j&&j.result&&j.result.list&&j.result.list[0];
  if(!r)throw new Error("empty");
  var byBuy=pct01(r.buyRatio),bySell=pct01(r.sellRatio);
  var byAll=(freshTs(r.timestamp,2*3600000)!=null&&byBuy!=null&&bySell!=null
    &&Math.abs(byBuy+bySell-100)<=1)?byBuy:null;
  if(byAll==null)throw new Error("Bybit empty/inconsistent");
  c.ex.Bybit={topLong:null,allLong:byAll,ts:apiNum(r.timestamp),
   note:"手機直連 "+used.replace("https://","")};
 });
 await pool(jobs,5);
 return c;
}
function consensus(c){
 /* 只用「頂尖」資料投票：Binance 頂尖持倉、Gate 頂尖持倉量；全體資料只作背離對照 */
 var tops=[],alls=[];
 var exMap=(c&&typeof c==="object"&&c.ex&&typeof c.ex==="object")?c.ex:{};
 ["Binance","Gate"].forEach(function(ex){var d=exMap[ex];
   if(d&&fin(d.topLong)!=null&&d.topLong>=0&&d.topLong<=100)tops.push(d.topLong);});
 Object.keys(exMap).forEach(function(ex){var d=exMap[ex];
   if(d&&fin(d.allLong)!=null&&d.allLong>=0&&d.allLong<=100)alls.push(d.allLong);});
 if(!tops.length)return{dir:"watch",label:"頂尖資料缺失",topAvg:null,allAvg:alls.length?alls.reduce(function(a,b){return a+b;},0)/alls.length:null,diverge:false,n:0};
 var topAvg=tops.reduce(function(a,b){return a+b;},0)/tops.length;
 var allAvg=alls.length?alls.reduce(function(a,b){return a+b;},0)/alls.length:null;
 var dir=topAvg>=55?"long":topAvg<=45?"short":"watch";
 var label=dir==="long"?(topAvg>=62?"頂尖強偏多":"頂尖偏多"):dir==="short"?(topAvg<=38?"頂尖強偏空":"頂尖偏空"):"頂尖中性/分歧";
 var diverge=allAvg!=null&&((topAvg>=55&&allAvg<=48)||(topAvg<=45&&allAvg>=52));
 return{dir:dir,label:label,topAvg:topAvg,allAvg:allAvg,diverge:diverge,n:tops.length};
}
async function fetchOkxLead(){
 var j=await getJSON("https://www.okx.com/api/v5/copytrading/public-lead-traders?instType=SWAP");
 if(!j||j.code!=="0")throw new Error("OKX code "+(j&&j.code));
 var ranks=(j.data&&j.data[0]&&Array.isArray(j.data[0].ranks))?j.data[0].ranks:[];
 return ranks.filter(function(r){return r&&typeof r==="object";}).slice(0,10).map(function(r){var pr=apiNum(r.pnlRatio);
  /* OKX pnlRatio/winRatio 皆為分數（實測 2026-12-25：pnlRatio 49.78=4978%、winRatio 0.52=52%），
     直接加 % 會低估 100 倍；pnl/aum 為 USDT 金額。 */
  return{nick:r.nickName,pnlRatioPct:pr!=null&&Math.abs(pr)<=1000?pr*100:null,winRatioPct:pct01(r.winRatio),
  pnl:apiNum(r.pnl),aum:apiNum(r.aum)!=null&&apiNum(r.aum)>=0?apiNum(r.aum):null,
  copy:apiNum(r.copyTraderNum)!=null&&apiNum(r.copyTraderNum)>=0?Math.floor(apiNum(r.copyTraderNum)):null,
  days:apiNum(r.leadDays)!=null&&apiNum(r.leadDays)>=0?Math.floor(apiNum(r.leadDays)):null};});
}
async function fetchHl(){
 var snap=await getJSON("traders-snapshot.json?t="+Date.now(),{cache:"no-store"});
 if(!snap||snap.version!==2||(snap.status!=="ok"&&snap.status!=="partial"))throw new Error("traders contract");
 var traders=(Array.isArray(snap.traders)?snap.traders:[]).filter(function(t){return t&&typeof t.addr==="string"&&/^0x[0-9a-fA-F]{40}$/.test(t.addr);}).slice(0,12);
 var out=traders.map(function(t){return Object.assign({},t,{positions:null,err:null});});
 await pool(out.map(function(t){return async function(){
  var j=await getJSON("https://api.hyperliquid.xyz/info",{method:"POST",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({type:"clearinghouseState",user:t.addr})});
  t.positions=(Array.isArray(j.assetPositions)?j.assetPositions:[]).map(function(p){var q=(p&&p.position)||{};return{
   coin:q.coin,szi:apiNum(q.szi),entry:apiNum(q.entryPx),
   /* HL: szi 有號幣量（正多負空）、positionValue/unrealizedPnl 為 USD、leverage.value 為倍數、
      liquidationPx 為 USD 強平價（可為 null） */
   lev:(function(v){return v!=null&&v>0&&v<=200?v:null;})(apiNum(q.leverage&&q.leverage.value)),
   liqPx:(function(v){return v!=null&&v>0?v:null;})(apiNum(q.liquidationPx)),
   upnl:apiNum(q.unrealizedPnl),
   notional:apiNum(q.positionValue)==null?null:Math.abs(apiNum(q.positionValue))};})
   .filter(function(p){return p.szi!=null&&p.szi!==0&&p.entry!=null&&p.entry>0
     &&p.notional!=null&&p.notional>=0;})
   .sort(function(a,b){return b.notional-a.notional;});
  t.liveValue=j.marginSummary?apiNum(j.marginSummary.accountValue):null;
 };}),6);
 return{at:apiNum(snap.at),traders:out};
}
function exRow(name,d){
 if(!d)return '<div class="tr-ex"><span class="tr-exname">'+name+'</span><span class="tr-miss">讀不到（區域封鎖或無此幣）</span></div>';
 var inR=function(v,lo,hi){return fin(v)!=null&&v>=lo&&v<=hi?v:null;};
 var main=inR(d.topLong,0,100)!=null?d.topLong:(inR(d.posLong,0,100)!=null?d.posLong:inR(d.allLong,0,100));
 var kind=inR(d.topLong,0,100)!=null?"頂尖持倉多方":(inR(d.posLong,0,100)!=null?"持倉多方（全體）":"帳戶多方（全體）");
 var bar=main==null?"":'<span class="tr-bar" aria-hidden="true"><i style="width:'+Math.max(0,Math.min(100,main)).toFixed(1)+'%"></i></span>';
 var extra=[];
 if(inR(d.topLong,0,100)!=null&&inR(d.allLong,0,100)!=null)extra.push("全體 "+pct(d.allLong));
 if(inR(d.posLong,0,100)!=null&&inR(d.allLong,0,100)!=null)extra.push("帳戶 "+pct(d.allLong));
 if(inR(d.taker,0,1000)!=null)extra.push("主動買賣比 "+d.taker.toFixed(2));
 if(inR(d.chg6h,-100,100)!=null)extra.push("頂尖比 6h "+signedPct(d.chg6h,1));
 if(typeof d.note==="string"&&d.note)extra.push(d.note);
 return '<div class="tr-ex"><span class="tr-exname">'+name+'</span>'+bar+
  '<span class="tr-val mono">'+kind+" "+pct(main)+'</span>'+
  (extra.length?'<span class="tr-extra mono">'+esc(extra.join(" · "))+"</span>":"")+"</div>";
}
function coinCard(c,stale){
 if(!c||typeof c!=="object")c={};
 var k=consensus(c); /* 卡片以 ex 原始資料重算，不信外加 consensus 標籤（嚴者勝） */
 var ex=(c.ex&&typeof c.ex==="object")?c.ex:{};
 var cls=stale?"watch":k.dir==="long"?"long":k.dir==="short"?"short":"watch";
 var concl=(stale?"⚠舊資料只作背景、不跟單：":"")+(k.topAvg==null?"頂尖資料缺失，不下結論。":
  "頂尖平均多方 "+pct(k.topAvg)+"（"+k.n+" 家頂尖資料）"+
  (k.allAvg!=null?"，全體平均 "+pct(k.allAvg):"")+
  (k.diverge?"。⚠ 頂尖與散戶背離：頂尖站反邊，散戶擁擠邊容易被掃。":
   k.dir==="long"?"。頂尖站在多方，跟隨也要等訊號閘門確認，不追價。":
   k.dir==="short"?"。頂尖站在空方，多單逆風。":"。頂尖沒共識，不跟單。"));
 return '<details class="card sig-row tr-card"><summary class="sig-head">'
  +'<span class="sig-l1"><h3 class="sym">'+esc(c.sym)+'</h3>'
  +'<span class="sig-status badge '+cls+'">'+esc(stale?k.label+"（舊資料，只作背景）":k.label)+"</span>"
  +'<span class="price mono">'+(k.topAvg==null?"—":pct(k.topAvg))+'</span>'
  +'<span class="chg mono">'+(k.diverge?"背離":k.n+" 家")+"</span></span>"
  +'<span class="sig-l2">'+esc(concl)+'</span></summary><div class="sig-detail">'
  +["Binance","Gate","Bitget","OKX","Bybit"].map(function(name){return exRow(name,ex[name]);}).join("")
  +'<p class="tr-concl">'+esc(concl)+"</p></div></details>";
}
function render(){
 var meta=el("tradersMeta"),cards=el("tradersCards"),lead=el("tradersLead");
 if(!meta||!cards)return;
 if(!store.coins){cards.innerHTML='<div class="loading">抓取各交易所頂尖交易員資料中…</div>';return;}
 var longs=store.coins.filter(function(c){return c.consensus.dir==="long";});
 var shorts=store.coins.filter(function(c){return c.consensus.dir==="short";});
 var div=store.coins.filter(function(c){return c.consensus.diverge;});
 var staleMeta=fin(store.at)==null||store.at>Date.now()+60000||Date.now()-store.at>5*60000
  ||(store.failedAt&&store.failedAt>store.at);
 meta.innerHTML='<div class="reco-empty"><div class="big">'+(staleMeta?"⚠舊資料（只作背景）：":"")+'頂尖偏多 '+longs.length+" 幣 · 頂尖偏空 "+shorts.length+
  " 幣 · 背離 "+div.length+" 幣</div>"+
  "Binance／Gate 頂尖持倉、Bitget／OKX／Bybit 全體對照、OKX 跟單榜、Hyperliquid 頂尖地址即時倉位。"+
  "MEXC 無公開多空資料。更新 "+twTime(store.at)+"（台灣時間），90 秒自動更新。"+
  (fin(store.at)==null||store.at>Date.now()+60000||Date.now()-store.at>5*60000?"⚠ 頂尖資料時間異常或已逾 5 分鐘未更新，結論降級只當背景，不跟單。":"")+
  (store.failedAt&&store.failedAt>store.at?"⚠ 本輪更新全失敗，顯示的是上一輪資料，結論降級只當背景。":"")+
  "頂尖站在哪邊只是參考，不加分、不放寬訊號門檻，跟單不保證獲利；公開榜過去績效不代表未來。</div>";
 var list=store.coins.slice();
 if(store.filter==="long")list=list.filter(function(c){return c.consensus.dir==="long";});
 else if(store.filter==="short")list=list.filter(function(c){return c.consensus.dir==="short";});
 else if(store.filter==="diverge")list=list.filter(function(c){return c.consensus.diverge;});
 var q=store.search.trim().toUpperCase();
 if(q)list=list.filter(function(c){return c.sym.indexOf(q)>=0;});
 list.sort(function(a,b){
  var av=a.consensus.topAvg==null?0:Math.abs(a.consensus.topAvg-50);
  var bv=b.consensus.topAvg==null?0:Math.abs(b.consensus.topAvg-50);return bv-av;});
 var staleCoins=fin(store.at)==null||store.at>Date.now()+60000||Date.now()-store.at>5*60000
  ||(store.failedAt&&store.failedAt>store.at);
 cards.innerHTML=list.length?list.map(function(c){return coinCard(c,staleCoins);}).join(""):'<div class="empty">沒有符合篩選的幣。</div>';
 var nav=el("navTradersCount");if(nav){nav.textContent=staleCoins?"–":longs.length+"/"+shorts.length;nav.setAttribute("role","img");nav.setAttribute("aria-label",staleCoins?"頂尖交易員資料偏舊":"頂尖偏多 "+longs.length+" 幣、頂尖偏空 "+shorts.length+" 幣");}
 if(lead){
  var h="";
  if(store.okxLead&&store.okxLead.length){
   h+='<section class="reco"><div class="reco-head"><h2>OKX 跟單頂尖交易員</h2><span class="reco-badge">公開榜 · 即時抓取</span></div>'+
    (store.leadAt&&Date.now()-store.leadAt>10*60000?'<p class="tr-extra">⚠ 跟單榜逾 10 分鐘未更新成功，排名可能已變，只當背景。</p>':"")+
    '<ol style="list-style:none;margin:0;padding:0">'+store.okxLead.map(function(r,i){return '<li class="tr-lead"><span class="mono">#'+(i+1)+"</span> <b>"+esc(r.nick)+
     '</b><span class="tr-extra mono">排行榜收益率（期間未提供）'+(isFinite(r.pnlRatioPct)?pct(r.pnlRatioPct):"—")+
     " · 排行榜勝率（OKX 公開榜，樣本/期間未提供，非本系統勝率）"+(isFinite(r.winRatioPct)?pct(r.winRatioPct):"—")+
     " · PnL "+money(r.pnl)+" · 管理資產 "+money(r.aum)+" · 跟單 "+(isFinite(r.copy)?r.copy:"—")+
     " 人 · 帶單 "+(isFinite(r.days)?r.days:"—")+" 天</span></li>";}).join("")+"</ol></section>";
  }
  if(store.hl&&store.hl.traders.length){
   h+='<section class="reco"><div class="reco-head"><h2>Hyperliquid 頂尖地址即時倉位</h2><span class="reco-badge">近月 PnL前段 · 倉位即時</span></div>'+
    '<p class="tr-extra">地址名單快照 '+twTime(store.hl.at)+'，倉位每次進站即時直查。'+(store.hlAt&&Date.now()-store.hlAt>10*60000?'⚠ 倉位逾 10 分鐘未更新成功，只當背景。':'')+(fin(store.hl.at)==null||store.hl.at>Date.now()+60000||Date.now()-store.hl.at>6*3600000?'⚠ 名單快照時間異常或已逾 6 小時偏舊，頂尖地址可能已換人，結論降級只當背景。':'')+'</p>'+
    '<ol style="list-style:none;margin:0;padding:0">'+store.hl.traders.map(function(t,i){
     var pos=t.positions==null?'<span class="tr-miss">倉位讀不到</span>':
      t.positions.length?t.positions.slice(0,4).map(function(p){
       return '<span class="badge mono '+(p.szi>0?"long":"short")+'">'+esc(p.coin)+(p.szi>0?" 多":" 空")+
        (fin(p.lev)!=null&&p.lev>0?" "+p.lev+"x":"")+" "+money(p.notional)+
        (fin(p.upnl)!=null?" 浮盈 "+money(p.upnl):"")+
        (fin(p.liqPx)!=null&&p.liqPx>0?" 強平 $"+fmtSig(p.liqPx):"")+"</span>";}).join(" "):
      '<span class="tr-extra">目前空倉</span>';
     return '<li class="tr-lead"><span class="mono">#'+(i+1)+" "+esc(t.addr.slice(0,6))+"…"+esc(t.addr.slice(-4))+
      '</span><span class="tr-extra mono">近月 PnL '+money(fin(t.monthPnl))+"（"+(fin(t.monthRoi)!=null?pct(t.monthRoi*100):"—")+"）· "+
      (t.liveValue!=null?"即時帳戶 "+money(t.liveValue):"帳戶（名單快照值）"+money(t.accountValue))+"</span><div>"+pos+"</div></li>";}).join("")+"</ol></section>";
  }
  lead.innerHTML=h;
 }
}
async function scanTraders(force){
 if(store.loading)return;
 if(!force&&store.coins&&store.at<=Date.now()+60000&&Date.now()-store.at<60000){render();return;}
 store.loading=true;render();
 try{
  var coins=COINS.map(blankCoin);
  await pool(coins.map(function(c){return function(){return fetchCoin(c);};}),4);
  coins.forEach(function(c){c.consensus=consensus(c);});
  var anyData=coins.some(function(c){return Object.keys(c.ex).length>0;});
  if(anyData){store.coins=coins;store.at=Date.now();store.failedAt=0;}
  else if(store.coins){store.failedAt=Date.now();} /* 全失敗保留舊資料並標示，不假裝剛更新 */
  else{store.coins=coins;store.at=Date.now();store.failedAt=Date.now();}
 }catch(e){if(store.coins)store.failedAt=Date.now();}
 try{store.okxLead=await fetchOkxLead();store.leadAt=Date.now();}catch(e){store.okxLead=store.okxLead||null;}
 try{store.hl=await fetchHl();store.hlAt=Date.now();}catch(e){}
 store.loading=false;render();
}
function bind(){
 document.querySelectorAll("[data-trfilter]").forEach(function(b){
  b.addEventListener("click",function(){store.filter=b.getAttribute("data-trfilter");
   document.querySelectorAll("[data-trfilter]").forEach(function(x){x.setAttribute("aria-pressed",x===b?"true":"false");});
   render();});});
 var s=el("tradersSearchInput");
 if(s)s.addEventListener("input",function(){store.search=s.value;render();});
 setInterval(function(){
  var v=el("tradersView");
  if(v&&!v.hidden&&!document.hidden)scanTraders(true);
 },90000);
}
document.addEventListener("dh-snapshot-changed",function(e){
 if(e.detail&&e.detail.file==="traders-snapshot.json"&&!document.hidden)scanTraders(true);});
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind);else bind();
window.scanTraders=scanTraders;
window.DHTraders={consensus:consensus,ratioToLongPct:ratioToLongPct,coinCard:coinCard,store:store};
})();
