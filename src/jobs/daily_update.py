"""每日更新任務：掃描訊號、寫入歸檔、更新紙上部位、輸出摘要

可由本機 cron 或 GitHub Actions 定時執行：
  python -m src.jobs.daily_update
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import yaml
from loguru import logger

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from src.data.collectors import MarketDataCollector, get_fear_greed_index
from src.learning.hard_learner import HardLearner
from src.paper.trader import PaperTrader
from src.risk.manager import RiskManager
from src.signals.engine import SignalEngine
from src.tracker.performance import PerformanceTracker

DATA_DIR = ROOT / "data"
ARCHIVE_DIR = DATA_DIR / "daily"
ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)


def load_config() -> dict:
    for name in ("settings.yaml", "settings.example.yaml"):
        p = ROOT / "config" / name
        if p.exists():
            with open(p, encoding="utf-8") as f:
                return yaml.safe_load(f) or {}
    return {
        "exchange": {"name": "binance"},
        "symbols": ["SOL/USDT", "AVAX/USDT", "SUI/USDT", "NEAR/USDT", "LINK/USDT",
                    "DOT/USDT", "INJ/USDT", "ARB/USDT", "OP/USDT", "APT/USDT"],
        "timeframes": ["4h", "1d"],
        "signal": {"min_score": 55, "require_confluence": 2},
        "risk": {"risk_per_trade": 0.01, "min_rr": 1.5, "atr_multiplier_sl": 1.5, "atr_multiplier_tp": 3.0,
                  "account_balance": 10000, "max_open_positions": 5},
    }


def run_daily() -> dict:
    cfg = load_config()
    now = datetime.now(timezone.utc)
    day_key = now.strftime("%Y-%m-%d")

    collector = MarketDataCollector(exchange_id=cfg.get("exchange", {}).get("name", "binance"))
    learner = HardLearner(storage_path=str(DATA_DIR / "hard_learner.json"))
    engine = SignalEngine(
        min_score=float(cfg.get("signal", {}).get("min_score", 55)),
        require_confluence=int(cfg.get("signal", {}).get("require_confluence", 2)),
        atr_sl_mult=float(cfg.get("risk", {}).get("atr_multiplier_sl", 1.5)),
        atr_tp_mult=float(cfg.get("risk", {}).get("atr_multiplier_tp", 3.0)),
        min_rr=float(cfg.get("risk", {}).get("min_rr", 1.5)),
        factor_weights=learner.get_weights(),
    )
    tracker = PerformanceTracker(storage_path=str(DATA_DIR / "trades.json"))
    paper = PaperTrader(
        storage_path=str(DATA_DIR / "paper_trades.json"),
        tracker=tracker,
        learner=learner,
    )
    risk = RiskManager(
        account_balance=float(paper.balance),
        risk_per_trade=float(cfg.get("risk", {}).get("risk_per_trade", 0.01)),
        max_open_positions=int(cfg.get("risk", {}).get("max_open_positions", 5)),
        max_total_risk=float(cfg.get("risk", {}).get("max_total_risk", 0.05)),
        max_leverage=float(cfg.get("risk", {}).get("max_leverage", 3.0)),
    )
    for existing in paper.positions.values():
        risk.register_open_position(
            existing.symbol, existing.direction, existing.entry,
            existing.stop_loss, existing.take_profit, existing.size,
        )

    symbols = cfg.get("symbols") or ["SOL/USDT"]
    timeframes = cfg.get("timeframes") or ["4h"]
    signals = []
    price_map = {}
    errors = []

    fg = get_fear_greed_index()

    for symbol in symbols:
        try:
            t = collector.fetch_ticker(symbol)
            if t.get("last"):
                price_map[symbol] = float(t["last"])
        except Exception as e:
            errors.append(f"ticker {symbol}: {e}")

        for tf in timeframes:
            try:
                df = collector.fetch_ohlcv(symbol, timeframe=tf, limit=250)
                if df.empty:
                    continue
                funding = collector.fetch_funding_rate(symbol)
                sig = engine.evaluate(symbol, tf, df, funding_rate=funding)
                if not sig:
                    continue
                pos = risk.calculate_size(sig)
                if pos is None:
                    errors.append(f"{symbol} {tf}: risk_gate_rejected")
                    continue
                item = sig.to_dict()
                item["position_size"] = pos.size
                item["notional"] = pos.notional
                item["risk_amount"] = pos.risk_amount
                paper.open_from_signal(sig, pos.size)
                signals.append(item)
            except Exception as e:
                errors.append(f"{symbol} {tf}: {e}")
                logger.exception(e)

    # 更新紙上持倉 TP/SL
    if price_map:
        paper.update_prices(price_map)

    signals.sort(key=lambda x: -x.get("score", 0))

    report = {
        "date": day_key,
        "generated_at": now.isoformat(),
        "fear_greed": fg,
        "signal_count": len(signals),
        "signals": signals,
        "paper": paper.status(),
        "performance": tracker.summary(),
        "learning": learner.summary(),
        "errors": errors[:20],
    }

    # 當日歸檔
    out_path = ARCHIVE_DIR / f"{day_key}.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    # 最新摘要（給 Dashboard / Actions 讀）
    latest = DATA_DIR / "latest_daily.json"
    latest.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    # Markdown 報告（方便在 GitHub 上看）
    md_lines = [
        f"# 每日訊號報告 {day_key}",
        "",
        f"- 產生時間 (UTC): `{now.isoformat()}`",
        f"- Fear & Greed: **{fg if fg is not None else '—'}**",
        f"- 訊號數量: **{len(signals)}**",
        f"- 紙上餘額: **{report['paper'].get('balance', '—')}**",
        "",
        "## 訊號列表",
        "",
    ]
    if not signals:
        md_lines.append("_今日無達到門檻的訊號_")
    else:
        md_lines.append("| 方向 | 幣種 | 週期 | 信心 | 進場 | SL | TP | R:R |")
        md_lines.append("|------|------|------|------|------|----|----|-----|")
        for s in signals:
            md_lines.append(
                f"| {s['direction']} | `{s['symbol']}` | {s['timeframe']} | {s['score']} | "
                f"{s['entry']:.6g} | {s['stop_loss']:.6g} | {s['take_profit']:.6g} | 1:{s['risk_reward']} |"
            )
            if s.get("reasons"):
                md_lines.append(f"")
                md_lines.append(f"- **{s['symbol']}** 理由: " + "; ".join(s["reasons"][:4]))

    md_path = ARCHIVE_DIR / f"{day_key}.md"
    md_path.write_text("\n".join(md_lines) + "\n", encoding="utf-8")
    (DATA_DIR / "LATEST_REPORT.md").write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    logger.info(f"每日更新完成: {len(signals)} 訊號 → {out_path}")
    return report


if __name__ == "__main__":
    logger.remove()
    logger.add(sys.stderr, level="INFO")
    result = run_daily()
    print(json.dumps({"date": result["date"], "signal_count": result["signal_count"], "fear_greed": result["fear_greed"]}, ensure_ascii=False))
