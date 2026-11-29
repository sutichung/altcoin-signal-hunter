"""Streamlit Dashboard - 山寨幣訊號獵手"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import streamlit as st
import yaml

from src.data.collectors import MarketDataCollector, get_fear_greed_index
from src.learning.hard_learner import HardLearner
from src.paper.trader import PaperTrader
from src.signals.engine import SignalEngine
from src.tracker.performance import PerformanceTracker

st.set_page_config(page_title="山寨幣訊號獵手", page_icon="🎯", layout="wide")
st.title("🎯 山寨幣訊號獵手 Dashboard")


@st.cache_data(ttl=60)
def load_cfg():
    p = Path("config/settings.yaml")
    if not p.exists():
        p = Path("config/settings.example.yaml")
    with open(p, encoding="utf-8") as f:
        return yaml.safe_load(f)


cfg = load_cfg()
col1, col2, col3 = st.columns(3)
fg = get_fear_greed_index()
col1.metric("Fear & Greed", fg if fg is not None else "—")
tracker = PerformanceTracker()
summary = tracker.summary()
col2.metric("歷史勝率", f"{summary.get('win_rate', 0):.1f}%" if summary.get("total_trades") else "—")
col3.metric("累計損益%", f"{summary.get('total_pnl_pct', 0):+.2f}%" if summary.get("total_trades") else "—")

st.divider()
tab_scan, tab_paper, tab_learn, tab_perf = st.tabs(["即時掃描", "紙上交易", "困難學習", "績效"])

with tab_scan:
    symbols = st.multiselect("幣種", cfg.get("symbols", ["SOL/USDT"]), default=cfg.get("symbols", [])[:5])
    tf = st.selectbox("週期", cfg.get("timeframes", ["4h"]), index=0)
    min_score = st.slider("最低信心", 40, 90, int(cfg.get("signal", {}).get("min_score", 65)))

    if st.button("開始掃描", type="primary"):
        collector = MarketDataCollector(exchange_id=cfg.get("exchange", {}).get("name", "binance"))
        engine = SignalEngine(min_score=min_score)
        results = []
        progress = st.progress(0)
        for i, sym in enumerate(symbols):
            df = collector.fetch_ohlcv(sym, timeframe=tf, limit=250)
            funding = collector.fetch_funding_rate(sym)
            sig = engine.evaluate(sym, tf, df, funding_rate=funding)
            if sig:
                results.append(sig)
            progress.progress((i + 1) / max(len(symbols), 1))

        if not results:
            st.warning("目前沒有符合條件的訊號")
        else:
            for sig in sorted(results, key=lambda x: -x.score):
                color = "green" if sig.direction == "LONG" else "red"
                st.markdown(f"### :{color}[{sig.direction}] `{sig.symbol}` — 信心 {sig.score:.1f}")
                c1, c2, c3, c4 = st.columns(4)
                c1.write(f"進場 **{sig.entry:.6g}**")
                c2.write(f"止損 **{sig.stop_loss:.6g}**")
                c3.write(f"止盈 **{sig.take_profit:.6g}**")
                c4.write(f"R:R **1:{sig.risk_reward:.2f}**")
                with st.expander("觸發理由"):
                    for r in sig.reasons:
                        st.write(f"• {r}")

with tab_paper:
    paper = PaperTrader()
    st.json(paper.status())
    st.caption("紙上交易會在掃描到訊號並手動/自動開倉後，依即時價格檢查 TP/SL。")

with tab_learn:
    learner = HardLearner()
    learner.print_summary()  # 也會寫入 log
    st.json(learner.summary())

with tab_perf:
    tracker.print_summary()
    st.json(summary)
