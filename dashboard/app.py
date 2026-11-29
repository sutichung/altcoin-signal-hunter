"""山寨幣訊號獵手 - 線上 Dashboard（免 API Key 即可掃描公開行情）"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import streamlit as st
import yaml

from src.data.collectors import MarketDataCollector, get_fear_greed_index
from src.learning.hard_learner import HardLearner
from src.paper.trader import PaperTrader
from src.risk.manager import RiskManager
from src.signals.engine import SignalEngine
from src.tracker.performance import PerformanceTracker

st.set_page_config(
    page_title="山寨幣訊號獵手",
    page_icon="🎯",
    layout="wide",
    initial_sidebar_state="expanded",
)

DEFAULT_SYMBOLS = [
    "SOL/USDT", "AVAX/USDT", "SUI/USDT", "NEAR/USDT", "LINK/USDT",
    "DOT/USDT", "ATOM/USDT", "INJ/USDT", "TIA/USDT", "ARB/USDT",
    "OP/USDT", "APT/USDT", "SEI/USDT", "WLD/USDT", "PEPE/USDT",
]


def load_cfg() -> dict:
    for p in [ROOT / "config/settings.yaml", ROOT / "config/settings.example.yaml"]:
        if p.exists():
            try:
                with open(p, encoding="utf-8") as f:
                    return yaml.safe_load(f) or {}
            except Exception:
                pass
    return {
        "symbols": DEFAULT_SYMBOLS,
        "timeframes": ["1h", "4h", "1d"],
        "signal": {"min_score": 55, "require_confluence": 2},
        "risk": {"risk_per_trade": 0.01, "min_rr": 1.5, "atr_multiplier_sl": 1.5, "atr_multiplier_tp": 3.0},
        "exchange": {"name": "binance"},
    }


cfg = load_cfg()

st.title("🎯 山寨幣訊號獵手")
st.caption("多因子訊號 · 做多/做空 · 進場/止損/止盈 · 自主困難學習 · 紙上交易｜僅供研究，非投資建議")

col1, col2, col3, col4 = st.columns(4)
with col1:
    try:
        fg = get_fear_greed_index()
    except Exception:
        fg = None
    st.metric("Fear & Greed", fg if fg is not None else "—")

tracker = PerformanceTracker(storage_path=str(ROOT / "data" / "trades.json"))
summary = tracker.summary()
with col2:
    st.metric("歷史勝率", f"{summary.get('win_rate', 0):.1f}%" if summary.get("total_trades") else "尚無資料")
with col3:
    st.metric("累計損益", f"{summary.get('total_pnl_pct', 0):+.2f}%" if summary.get("total_trades") else "—")
with col4:
    st.metric("交易筆數", summary.get("total_trades", 0))

st.divider()
tab_scan, tab_paper, tab_learn, tab_perf, tab_help = st.tabs(
    ["📡 即時掃描", "📝 紙上交易", "🧠 困難學習", "📊 績效", "❓ 使用說明"]
)

with tab_scan:
    st.subheader("掃描山寨幣訊號")
    left, right = st.columns([2, 1])
    with left:
        symbols = st.multiselect(
            "幣種",
            options=list(dict.fromkeys(cfg.get("symbols", DEFAULT_SYMBOLS) + DEFAULT_SYMBOLS)),
            default=(cfg.get("symbols") or DEFAULT_SYMBOLS)[:6],
        )
    with right:
        tf = st.selectbox("週期", cfg.get("timeframes", ["1h", "4h", "1d"]), index=1)
        min_score = st.slider("最低信心分數", 40, 90, int(cfg.get("signal", {}).get("min_score", 55)))
        paper_on = st.checkbox("掃描後寫入紙上交易", value=False)

    if st.button("🚀 開始掃描", type="primary", use_container_width=True):
        if not symbols:
            st.error("請至少選一個幣種")
        else:
            collector = MarketDataCollector(exchange_id=cfg.get("exchange", {}).get("name", "binance"))
            engine = SignalEngine(
                min_score=min_score,
                require_confluence=int(cfg.get("signal", {}).get("require_confluence", 2)),
                atr_sl_mult=float(cfg.get("risk", {}).get("atr_multiplier_sl", 1.5)),
                atr_tp_mult=float(cfg.get("risk", {}).get("atr_multiplier_tp", 3.0)),
                min_rr=float(cfg.get("risk", {}).get("min_rr", 1.5)),
            )
            risk_mgr = RiskManager(account_balance=10000, risk_per_trade=0.01)
            paper = PaperTrader(
                storage_path=str(ROOT / "data" / "paper_trades.json"),
                tracker=tracker,
                learner=HardLearner(storage_path=str(ROOT / "data" / "hard_learner.json")),
            ) if paper_on else None

            results = []
            errors = []
            bar = st.progress(0)
            status = st.empty()
            for i, sym in enumerate(symbols):
                status.write(f"掃描中… `{sym}`")
                try:
                    df = collector.fetch_ohlcv(sym, timeframe=tf, limit=250)
                    if df is None or df.empty:
                        errors.append(f"{sym}: 無資料")
                    else:
                        funding = collector.fetch_funding_rate(sym)
                        sig = engine.evaluate(sym, tf, df, funding_rate=funding)
                        if sig:
                            results.append(sig)
                            if paper:
                                pos = risk_mgr.calculate_size(sig)
                                if pos:
                                    paper.open_from_signal(sig, pos.size)
                except Exception as e:
                    errors.append(f"{sym}: {e}")
                bar.progress((i + 1) / len(symbols))
            status.empty()

            if errors:
                with st.expander(f"部分幣種失敗 ({len(errors)})"):
                    for e in errors:
                        st.caption(e)

            if not results:
                st.warning("目前沒有達到信心門檻的訊號。可把「最低信心分數」調低再試。")
            else:
                st.success(f"找到 {len(results)} 個訊號")
                for sig in sorted(results, key=lambda x: -x.score):
                    color = "green" if sig.direction == "LONG" else "red"
                    with st.container(border=True):
                        st.markdown(f"### :{color}[**{sig.direction}**] `{sig.symbol}` · 信心 **{sig.score:.1f}** · {sig.timeframe}")
                        c1, c2, c3, c4 = st.columns(4)
                        c1.metric("進場", f"{sig.entry:.6g}")
                        c2.metric("止損 SL", f"{sig.stop_loss:.6g}")
                        c3.metric("止盈 TP", f"{sig.take_profit:.6g}")
                        c4.metric("R:R", f"1:{sig.risk_reward:.2f}")
                        if sig.funding_rate is not None:
                            st.caption(f"資金費率 {sig.funding_rate*100:.4f}%")
                        with st.expander("觸發理由"):
                            for r in sig.reasons:
                                st.write(f"• {r}")

with tab_paper:
    st.subheader("紙上帳戶")
    paper = PaperTrader(
        storage_path=str(ROOT / "data" / "paper_trades.json"),
        tracker=tracker,
        learner=HardLearner(storage_path=str(ROOT / "data" / "hard_learner.json")),
    )
    st.json(paper.status())
    st.info("在「即時掃描」勾選「掃描後寫入紙上交易」，命中訊號會自動開倉；之後再掃描時會用最新價檢查 TP/SL。")

with tab_learn:
    st.subheader("自主困難學習狀態")
    learner = HardLearner(storage_path=str(ROOT / "data" / "hard_learner.json"))
    data = learner.summary()
    st.metric("困難樣本數", data.get("hard_examples", 0))
    rules = data.get("rules") or {}
    if not rules:
        st.info("尚無學習資料。用紙上交易跑幾輪並平倉後，這裡會出現各因子權重與勝率。")
    else:
        rows = []
        for name, info in rules.items():
            rows.append({
                "因子": name,
                "權重": info["weight"],
                "勝率%": info["win_rate"],
                "樣本": info["samples"],
                "累計PnL": info["total_pnl"],
                "建議淘汰": "是" if info["disabled_candidate"] else "",
            })
        st.dataframe(rows, use_container_width=True)

with tab_perf:
    st.subheader("績效摘要")
    if not summary.get("total_trades"):
        st.info("尚無已平倉紀錄。")
    else:
        a, b, c, d = st.columns(4)
        a.metric("勝率", f"{summary['win_rate']:.1f}%")
        b.metric("期望值%", f"{summary['expectancy_pct']:+.2f}")
        c.metric("平均獲利%", f"{summary['avg_win_pct']:+.2f}")
        d.metric("平均虧損%", f"{summary['avg_loss_pct']:+.2f}")
        st.json(summary)

with tab_help:
    st.markdown("""
### 怎麼用
1. 到 **即時掃描** 選幣種與週期，按「開始掃描」  
2. 不需 API Key（讀公開行情）  
3. 可勾選寫入**紙上交易**，之後系統會依價格檢查止盈止損  
4. 平倉結果會進入**困難學習**，自動調整因子權重  

### 注意
- 僅供學習研究，**不是投資建議**  
- 山寨幣波動大，任何策略都可能虧損  
- Telegram / Discord 推播請在本機 `config/settings.yaml` 設定後用 CLI 執行  

### 本機指令
```bash
pip install -r requirements.txt
python -m src.main --mode scan --timeframe 4h
streamlit run dashboard/app.py
```
""")
