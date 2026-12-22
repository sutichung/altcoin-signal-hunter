"use strict";
/* 實時頂尖交易員專區：每個交易所都接（公開數據，瀏覽器直連，90 秒自動刷新）
   Binance：頂尖交易員持倉多空比＋頂尖帳戶比＋全體（散戶）帳戶比
   Gate：頂尖交易員持倉量比（top_lsr_size）＋全體帳戶比＋主動買賣比
   Bitget：持倉多空比＋帳戶多空比（全體，非頂尖專屬，誠實標示）
   OKX：全體多空帳戶比＋主動買賣量比＋跟單頂尖交易員榜（個人）
   Hyperliquid：近月 PnL 頂尖地址（後台快照）＋即時倉位直查（個人，實時）
   Bybit：全體帳戶比（區域封鎖時誠實標示讀不到）
   MEXC：無公開多空/頂尖數據，誠實標示，不造假。
   結論只給方向參考，不加分、不放寬訊號門檻、不保證獲利；跟單≠穩賺。 */
(function(){
var COINS=["BTC","ETH","SOL","XRP","DOGE","ADA","LINK","AVAX","BNB","LTC","NEAR","SUI"];
var store={coins:null,at:0,loading:false,filter:"all",search:"",okxLead:null,hl:null,hlAt:0,exStatus:{}};
function el(id){return document.getElementById(id);}
function esc(s){return String(s==null?"":s).replace(/[&<>\"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];});}
function pct(v){return v==null||!isFinite(v)?"—":v.toFixed(1)+"%";}
function ratioToLongPct(r){return (r==null||!isFinite(r)||r<=0)?null:r/(1+r)*100;}
function twTime(ts){try{return new Date(ts).toLocaleString("zh-TW",{timeZone:"Asia/Taipei",hour12:false,month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});}catch(e){return"";}}
function money(v){if(v==null||!isFinite(v))return"—";var a=Math.abs(v),s=v<0?"-":"";
 if(a>=1e8)return s+"$"+(a/1e8).toFixed(2)+"億";if(a>=1e4)return s+"$"+(a/1e4).toFixed(1)+"萬";return s+"$"+a.toFixed(0);}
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
/* 每幣每交易所回傳 {topLong:頂尖多方%, allLong:全體多方%, taker:主動買賣比, note}，缺的欄位 null */
function blankCoin(sym){return{sym:sym,ex:{},consensus:null};}
async function fetchCoin(c){
 var sym=c.sym,jobs=[];
 jobs.push(async function(){ /* Binance 頂尖持倉＋全體 */
  var top=await getJSON("https://fapi.binance.com/futures/data/topLongShortPositionRatio?symbol="+sym+"USDT&period=1h&limit=7");
  var last=top[top.length-1],first=top[0];
  var g=await getJSON("https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol="+sym+"USDT&period=1h&limit=1");
  var gl=g[g.length-1];
  c.ex.Binance={topLong:parseFloat(last.longAccount)*100,
    allLong:gl?parseFloat(gl.longAccount)*100:null,
    chg6h:(first&&parseFloat(first.longShortRatio)>0)?(parseFloat(last.longShortRatio)/parseFloat(first.longShortRatio)-1)*100:null,
    ts:last.timestamp};
 });
 jobs.push(async function(){ /* Gate 頂尖持倉量 */
  var rows=await getJSON("https://api.gateio.ws/api/v4/futures/usdt/contract_stats?contract="+sym+"_USDT&interval=1h&limit=1");
  var r=rows[rows.length-1];if(!r)throw new Error("empty");
  c.ex.Gate={topLong:ratioToLongPct(r.top_lsr_size),allLong:ratioToLongPct(r.lsr_account),
    taker:r.lsr_taker,ts:r.time*1000};
 });
 jobs.push(async function(){ /* Bitget 持倉＋帳戶（全體） */
  var p=await getJSON("https://api.bitget.com/api/v2/mix/market/position-long-short?symbol="+sym+"USDT&productType=USDT-FUTURES&period=1H");
  var a=await getJSON("https://api.bitget.com/api/v2/mix/market/account-long-short?symbol="+sym+"USDT&productType=USDT-FUTURES&period=1H");
  var pl=(p.data||[]).slice(-1)[0],al=(a.data||[]).slice(-1)[0];
  if(!pl&&!al)throw new Error("empty");
  c.ex.Bitget={topLong:null,posLong:pl?parseFloat(pl.longPositionRatio)*100:null,
    allLong:al?parseFloat(al.longAccountRatio)*100:null,ts:pl?parseInt(pl.ts):null};
 });
 jobs.push(async function(){ /* OKX 全體帳戶比＋主動買賣量 */
  var j=await getJSON("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy="+sym+"&period=1H");
  var v=parseFloat((j.data||[])[0]&&j.data[0][1]);
  var taker=null;
  try{var tv=await getJSON("https://www.okx.com/api/v5/rubik/stat/taker-volume?ccy="+sym+"&instType=CONTRACTS&period=1H");
   var row=(tv.data||[])[1]||(tv.data||[])[0];
   if(row&&parseFloat(row[2])>0)taker=parseFloat(row[1])/parseFloat(row[2]);}catch(e){}
  if(!isFinite(v))throw new Error("empty");
  c.ex.OKX={topLong:null,allLong:ratioToLongPct(v),taker:taker,ts:parseInt(j.data[0][0])};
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
  var r=j&&j.result&&j.result.list&&j.result.list[0];
  if(!r)throw new Error("empty");
  c.ex.Bybit={topLong:null,allLong:parseFloat(r.buyRatio)*100,ts:parseInt(r.timestamp),
   note:"手機直連 "+used.replace("https://","")};
 });
 await pool(jobs,5);
 return c;
}
function consensus(c){
 /* 只用「頂尖」數據投票：Binance 頂尖持倉、Gate 頂尖持倉量；全體數據只作背離對照 */
 var tops=[],alls=[];
 ["Binance","Gate"].forEach(function(ex){var d=c.ex[ex];if(d&&d.topLong!=null&&isFinite(d.topLong))tops.push(d.topLong);});
 Object.keys(c.ex).forEach(function(ex){var d=c.ex[ex];if(d&&d.allLong!=null&&isFinite(d.allLong))alls.push(d.allLong);});
 if(!tops.length)return{dir:"watch",label:"頂尖數據缺失",topAvg:null,allAvg:alls.length?alls.reduce(function(a,b){return a+b;},0)/alls.length:null,diverge:false};
 var topAvg=tops.reduce(function(a,b){return a+b;},0)/tops.length;
 var allAvg=alls.length?alls.reduce(function(a,b){return a+b;},0)/alls.length:null;
 var dir=topAvg>=55?"long":topAvg<=45?"short":"watch";
 var label=dir==="long"?(topAvg>=62?"頂尖強偏多":"頂尖偏多"):dir==="short"?(topAvg<=38?"頂尖強偏空":"頂尖偏空"):"頂尖中性/分歧";
 var diverge=allAvg!=null&&((topAvg>=55&&allAvg<=48)||(topAvg<=45&&allAvg>=52));
 return{dir:dir,label:label,topAvg:topAvg,allAvg:allAvg,diverge:diverge,n:tops.length};
}
async function fetchOkxLead(){
 var j=await getJSON("https://www.okx.com/api/v5/copytrading/public-lead-traders?instType=SWAP");
 var ranks=(j.data&&j.data[0]&&j.data[0].ranks)||[];
 return ranks.slice(0,10).map(function(r){return{nick:r.nickName,pnlRatio:parseFloat(r.pnlRatio),
  pnl:parseFloat(r.pnl),aum:parseFloat(r.aum),copy:parseInt(r.copyTraderNum),days:parseInt(r.leadDays)};});
}
async function fetchHl(){
 var snap=await getJSON("traders-snapshot.json?t="+Date.now(),{cache:"no-store"});
 var traders=(snap.traders||[]).slice(0,12);
 var out=traders.map(function(t){return Object.assign({},t,{positions:null,err:null});});
 await pool(out.map(function(t){return async function(){
  var j=await getJSON("https://api.hyperliquid.xyz/info",{method:"POST",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({type:"clearinghouseState",user:t.addr})});
  t.positions=(j.assetPositions||[]).map(function(p){var q=p.position;return{
   coin:q.coin,szi:parseFloat(q.szi),entry:parseFloat(q.entryPx),
   lev:q.leverage&&q.leverage.value,upnl:parseFloat(q.unrealizedPnl),
   notional:Math.abs(parseFloat(q.positionValue)||0)};})
   .filter(function(p){return p.szi!==0;})
   .sort(function(a,b){return b.notional-a.notional;});
  t.liveValue=j.marginSummary?parseFloat(j.marginSummary.accountValue):null;
 };}),6);
 return{at:snap.at,traders:out};
}
function exRow(name,d){
 if(!d)return '<div class="tr-ex"><span class="tr-exname">'+name+'</span><span class="tr-miss">讀不到（區域封鎖或無此幣）</span></div>';
 var main=d.topLong!=null?d.topLong:(d.posLong!=null?d.posLong:d.allLong);
 var kind=d.topLong!=null?"頂尖持倉多方":(d.posLong!=null?"持倉多方（全體）":"帳戶多方（全體）");
 var bar=main==null?"":'<span class="tr-bar"><i style="width:'+Math.max(0,Math.min(100,main)).toFixed(1)+'%"></i></span>';
 var extra=[];
 if(d.topLong!=null&&d.allLong!=null)extra.push("全體 "+pct(d.allLong));
 if(d.posLong!=null&&d.allLong!=null)extra.push("帳戶 "+pct(d.allLong));
 if(d.taker!=null&&isFinite(d.taker))extra.push("主動買賣比 "+d.taker.toFixed(2));
 if(d.chg6h!=null&&isFinite(d.chg6h))extra.push("頂尖比6h "+(d.chg6h>=0?"+":"")+d.chg6h.toFixed(1)+"%");
 if(d.note)extra.push(d.note);
 return '<div class="tr-ex"><span class="tr-exname">'+name+'</span>'+bar+
  '<span class="tr-val mono">'+kind+" "+pct(main)+'</span>'+
  (extra.length?'<span class="tr-extra">'+esc(extra.join(" · "))+"</span>":"")+"</div>";
}
function coinCard(c){
 var k=c.consensus;
 var cls=k.dir==="long"?"long":k.dir==="short"?"short":"watch";
 var concl=k.topAvg==null?"頂尖數據缺失，不下結論。":
  "頂尖平均多方 "+pct(k.topAvg)+"（"+k.n+" 家頂尖數據）"+
  (k.allAvg!=null?"，全體平均 "+pct(k.allAvg):"")+
  (k.diverge?"。⚠ 頂尖與散戶背離：頂尖站反邊，散戶擁擠邊容易被掃。":
   k.dir==="long"?"。頂尖站在多方，跟隨也要等訊號閘門確認，不追價。":
   k.dir==="short"?"。頂尖站在空方，多單逆風。":"。頂尖沒共識，不跟單。");
 return '<article class="card tr-card"><div class="card-head"><h3>'+esc(c.sym)+
  ' <span class="badge '+cls+'">'+esc(k.label)+"</span></h3></div>"+
  ["Binance","Gate","Bitget","OKX","Bybit"].map(function(ex){return exRow(ex,c.ex[ex]);}).join("")+
  '<p class="tr-concl">'+esc(concl)+"</p></article>";
}
function render(){
 var meta=el("tradersMeta"),cards=el("tradersCards"),lead=el("tradersLead");
 if(!meta||!cards)return;
 if(!store.coins){cards.innerHTML='<div class="loading">抓取各交易所頂尖交易員數據中…</div>';return;}
 var longs=store.coins.filter(function(c){return c.consensus.dir==="long";});
 var shorts=store.coins.filter(function(c){return c.consensus.dir==="short";});
 var div=store.coins.filter(function(c){return c.consensus.diverge;});
 meta.innerHTML='<div class="reco-empty"><div class="big">頂尖偏多 '+longs.length+" 幣 · 頂尖偏空 "+shorts.length+
  " 幣 · 背離 "+div.length+" 幣</div>"+
  "Binance／Gate 頂尖持倉、Bitget／OKX／Bybit 全體對照、OKX 跟單榜、Hyperliquid 頂尖地址即時倉位。"+
  "MEXC 無公開多空數據。更新 "+twTime(store.at)+"（台灣時間），90 秒自動刷新。"+
  (Date.now()-store.at>5*60000?"⚠ 頂尖數據已逾 5 分鐘未刷新（抓取失敗），結論降級只當背景，不跟單。":"")+
  "頂尖站在哪邊只是參考，不加分、不放寬訊號門檻，跟單不保證獲利。</div>";
 var list=store.coins.slice();
 if(store.filter==="long")list=list.filter(function(c){return c.consensus.dir==="long";});
 else if(store.filter==="short")list=list.filter(function(c){return c.consensus.dir==="short";});
 else if(store.filter==="diverge")list=list.filter(function(c){return c.consensus.diverge;});
 var q=store.search.trim().toUpperCase();
 if(q)list=list.filter(function(c){return c.sym.indexOf(q)>=0;});
 list.sort(function(a,b){
  var av=a.consensus.topAvg==null?0:Math.abs(a.consensus.topAvg-50);
  var bv=b.consensus.topAvg==null?0:Math.abs(b.consensus.topAvg-50);return bv-av;});
 cards.innerHTML=list.length?list.map(coinCard).join(""):'<div class="empty">沒有符合篩選的幣。</div>';
 var nav=el("navTradersCount");if(nav)nav.textContent=longs.length+"/"+shorts.length;
 if(lead){
  var h="";
  if(store.okxLead&&store.okxLead.length){
   h+='<section class="reco"><div class="reco-head"><h2>OKX 跟單頂尖交易員</h2><span class="reco-badge">公開榜 · 即時抓取</span></div>'+
    store.okxLead.map(function(r,i){return '<div class="tr-lead"><span class="mono">#'+(i+1)+"</span> <b>"+esc(r.nick)+
     '</b><span class="tr-extra">收益率 '+(isFinite(r.pnlRatio)?r.pnlRatio.toFixed(1)+"%":"—")+
     " · PnL "+money(r.pnl)+" · 管理資產 "+money(r.aum)+" · 跟單 "+(isFinite(r.copy)?r.copy:"—")+
     " 人 · 帶單 "+(isFinite(r.days)?r.days:"—")+" 天</span></div>";}).join("")+"</section>";
  }
  if(store.hl&&store.hl.traders.length){
   h+='<section class="reco"><div class="reco-head"><h2>Hyperliquid 頂尖地址即時倉位</h2><span class="reco-badge">近月PnL前段 · 倉位實時</span></div>'+
    '<p class="tr-extra">地址名單快照 '+twTime(store.hl.at)+'，倉位每次進站即時直查。'+(Date.now()-store.hl.at>12*3600000?'⚠ 名單快照已逾 12 小時過期，頂尖地址可能已換人，結論降級只當背景。':'')+'</p>'+
    store.hl.traders.map(function(t,i){
     var pos=t.positions==null?'<span class="tr-miss">倉位讀不到</span>':
      t.positions.length?t.positions.slice(0,4).map(function(p){
       return '<span class="badge '+(p.szi>0?"long":"short")+'">'+esc(p.coin)+(p.szi>0?" 多":" 空")+
        (p.lev?" "+p.lev+"x":"")+" "+money(p.notional)+
        (isFinite(p.upnl)?" 浮盈 "+money(p.upnl):"")+"</span>";}).join(" "):
      '<span class="tr-extra">目前空倉</span>';
     return '<div class="tr-lead"><span class="mono">#'+(i+1)+" "+esc(t.addr.slice(0,6))+"…"+esc(t.addr.slice(-4))+
      '</span><span class="tr-extra">近月PnL '+money(t.monthPnl)+"（"+(t.monthRoi*100).toFixed(1)+"%）· 帳戶 "+
      money(t.liveValue!=null?t.liveValue:t.accountValue)+"</span><div>"+pos+"</div></div>";}).join("")+"</section>";
  }
  lead.innerHTML=h;
 }
}
async function scanTraders(force){
 if(store.loading)return;
 if(!force&&store.coins&&Date.now()-store.at<60000){render();return;}
 store.loading=true;render();
 try{
  var coins=COINS.map(blankCoin);
  await pool(coins.map(function(c){return function(){return fetchCoin(c);};}),4);
  coins.forEach(function(c){c.consensus=consensus(c);});
  store.coins=coins;store.at=Date.now();
 }catch(e){}
 try{store.okxLead=await fetchOkxLead();}catch(e){store.okxLead=store.okxLead||null;}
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
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind);else bind();
window.scanTraders=scanTraders;
window.DHTraders={consensus:consensus,ratioToLongPct:ratioToLongPct,coinCard:coinCard,store:store};
})();
