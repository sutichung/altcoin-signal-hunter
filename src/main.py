"""山寨幣訊號獵手 - 主程式入口"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import yaml
from loguru import logger
from rich.console import Console
from rich.table import Table

# 讓 src 可以被正確 import
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.data.collectors import MarketDataCollector, get_fear_greed_index
from src.risk.manager import RiskManager
from src.signals.engine import SignalEngine
from src.tracker.performance import PerformanceTracker

console = Console()


def load_config(path: str = "config/settings.yaml") -> dict:
    p = Path(path)
    if not p.exists():
        example = Path("config/settings.example.yaml")
        if example.exists():
            logger.warning(f"找不到 {path}，改用 example 設定")
            p = example
        else:
            logger.error("找不到設定檔，請先複製 settings.example.yaml")
            sys.exit(1)
    with open(p, encoding="utf-8") as f:
        return yaml.safe_load(f)


def print_signal(sig, position=None):
    color = "green" if sig.direction == "LONG" else "red"
    table = Table(title=f"[{color}]{sig.direction}[/{color}] {sig.symbol} ({sig.timeframe})")
    table.add_column("項目", style="cyan")
    table.add_column("數值", style="white")

    table.add_row("信心分數", f"{sig.score:.1f} / 100")
    table.add_row("進場價", f"{sig.entry:.6g}")
    table.add_row("止損 (SL)", f"{sig.stop_loss:.6g}")
    table.add_row("止盈 (TP)", f"{sig.take_profit:.6g}")
    table.add_row("風險報酬比", f"1 : {sig.risk_reward:.2f}")
    table.add_row("ATR", f"{sig.atr:.6g}")
    if sig.funding_rate is not None:
        table.add_row("資金費率", f"{sig.funding_rate * 100:.4f}%")
    if position:
        table.add_row("建議部位", f"{position.size} (約 {position.notional} USDT)")
        table.add_row("風險金額", f"{position.risk_amount} USDT ({position.risk_percent}%)")

    console.print(table)
    console.print("[bold]觸發理由：[/bold]")
    for r in sig.reasons:
        console.print(f"  • {r}")
    console.print()


def run_scan(cfg: dict):
    exchange_cfg = cfg.get("exchange", {})
    collector = MarketDataCollector(
        exchange_id=exchange_cfg.get("name", "binance"),
        api_key=exchange_cfg.get("api_key", ""),
        api_secret=exchange_cfg.get("api_secret", ""),
        testnet=exchange_cfg.get("testnet", False),
    )

    signal_cfg = cfg.get("signal", {})
    engine = SignalEngine(
        min_score=signal_cfg.get("min_score", 65),
        require_confluence=signal_cfg.get("require_confluence", 3),
        atr_sl_mult=cfg.get("risk", {}).get("atr_multiplier_sl", 1.5),
        atr_tp_mult=cfg.get("risk", {}).get("atr_multiplier_tp", 3.0),
        min_rr=cfg.get("risk", {}).get("min_rr", 1.5),
    )

    risk_mgr = RiskManager(
        account_balance=10000,  # 可從設定或環境變數讀取
        risk_per_trade=cfg.get("risk", {}).get("risk_per_trade", 0.01),
        max_open_positions=cfg.get("risk", {}).get("max_open_positions", 5),
    )

    symbols = cfg.get("symbols", ["SOL/USDT"])
    timeframes = cfg.get("timeframes", ["4h"])

    fg = get_fear_greed_index()
    if fg is not None:
        console.print(f"[bold]市場恐懼貪婪指數：[/bold] {fg}")

    console.print(f"\n開始掃描 {len(symbols)} 個幣種 × {len(timeframes)} 個週期...\n")

    found = 0
    for symbol in symbols:
        for tf in timeframes:
            df = collector.fetch_ohlcv(symbol, timeframe=tf, limit=250)
            if df.empty:
                continue

            funding = collector.fetch_funding_rate(symbol)
            signal = engine.evaluate(symbol, tf, df, funding_rate=funding)

            if signal:
                found += 1
                pos = risk_mgr.calculate_size(signal)
                print_signal(signal, pos)

    if found == 0:
        console.print("[yellow]目前沒有符合條件的高信心訊號。[/yellow]")
    else:
        console.print(f"[bold green]共發現 {found} 個訊號[/bold green]")


def main():
    parser = argparse.ArgumentParser(description="山寨幣訊號獵手")
    parser.add_argument("--mode", choices=["scan", "stats"], default="scan")
    parser.add_argument("--config", default="config/settings.yaml")
    parser.add_argument("--timeframe", default=None, help="覆寫設定檔中的 timeframe")
    args = parser.parse_args()

    cfg = load_config(args.config)

    if args.timeframe:
        cfg["timeframes"] = [args.timeframe]

    if args.mode == "scan":
        run_scan(cfg)
    elif args.mode == "stats":
        tracker = PerformanceTracker()
        tracker.print_summary()


if __name__ == "__main__":
    main()
