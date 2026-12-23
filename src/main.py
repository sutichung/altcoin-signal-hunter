"""山寨幣訊號獵手 - 主程式入口"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import yaml
from loguru import logger
from rich.console import Console
from rich.table import Table

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from src.data.collectors import MarketDataCollector, get_fear_greed_index
from src.learning.hard_learner import HardLearner
from src.ml.ensemble import EnsemblePredictor
from src.notify.discord import DiscordNotifier
from src.notify.telegram import TelegramNotifier
from src.onchain.whale import WhaleWatcher
from src.paper.trader import PaperTrader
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


def print_signal(sig, position=None, ml_info: str = ""):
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
    if ml_info:
        table.add_row("ML Ensemble", ml_info)
    if position:
        table.add_row("建議部位", f"{position.size} (約 {position.notional} USDT)")
        table.add_row("風險金額", f"{position.risk_amount} USDT ({position.risk_percent}%)")

    console.print(table)
    console.print("[bold]觸發理由：[/bold]")
    for r in sig.reasons:
        console.print(f"  • {r}")
    console.print()


def build_notifiers(cfg: dict):
    n = cfg.get("notify", {})
    tg = TelegramNotifier(n.get("telegram_bot_token", ""), str(n.get("telegram_chat_id", "")))
    dc = DiscordNotifier(n.get("discord_webhook", ""))
    return tg, dc


def run_scan(cfg: dict, paper_mode: bool = False):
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

    # 困難學習權重覆蓋
    learner = HardLearner()
    weights = learner.get_weights()
    if weights:
        console.print(f"[dim]已載入自主學習權重: {len(weights)} 個因子[/dim]")

    paper = PaperTrader(tracker=PerformanceTracker(), learner=learner) if paper_mode else None
    risk_mgr = RiskManager(
        account_balance=paper.balance if paper else cfg.get("risk", {}).get("account_balance", 10000),
        risk_per_trade=cfg.get("risk", {}).get("risk_per_trade", 0.01),
        max_open_positions=cfg.get("risk", {}).get("max_open_positions", 5),
        max_total_risk=cfg.get("risk", {}).get("max_total_risk", 0.05),
        max_leverage=cfg.get("risk", {}).get("max_leverage", 3.0),
    )
    if paper:
        for existing in paper.positions.values():
            risk_mgr.register_open_position(
                existing.symbol, existing.direction, existing.entry,
                existing.stop_loss, existing.take_profit, existing.size,
            )

    ml = EnsemblePredictor()
    ml.load()

    whale = WhaleWatcher()
    tg, dc = build_notifiers(cfg)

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
            if not signal:
                continue

            # ML 輔助確認
            ml_dir, ml_conf = ml.predict(df)
            ml_info = ""
            if ml.is_fitted and ml_conf > 0.45:
                ml_map = {1: "LONG", -1: "SHORT", 0: "NEUTRAL"}
                ml_label = ml_map.get(ml_dir, "?")
                ml_info = f"{ml_label} ({ml_conf:.0%})"
                # 若 ML 與規則方向相反且信心高，可選擇降權（此處僅顯示）
                if ml_label not in ("NEUTRAL", signal.direction) and ml_conf > 0.6:
                    signal.score *= 0.85
                    signal.reasons.append(f"ML 與規則方向不一致，信心下調 → {signal.score:.1f}")

            # 鏈上 / 槓桿流向代理
            if len(df) >= 5:
                price_chg = (df["close"].iloc[-1] / df["close"].iloc[-5] - 1) * 100
                alert = whale.score_from_funding_and_oi(funding, None, price_chg)
                if alert and abs(alert.score) >= 25:
                    signal.reasons.append(f"[槓桿流向] {alert.reason}")

            pos = risk_mgr.calculate_size(signal)
            if pos is None:
                console.print(f"[yellow]風險閘門拒絕 {symbol} {tf}：持倉數／重複標的／總風險預算不合格[/yellow]")
                continue
            found += 1
            print_signal(signal, pos, ml_info=ml_info)

            pos_text = ""
            if pos:
                pos_text = f"建議部位 {pos.size} ≈ {pos.notional} USDT | 風險 {pos.risk_percent}%"

            tg.send_signal(signal, pos_text)
            dc.send_signal(signal, pos_text)

            if paper and pos:
                paper.open_from_signal(signal, pos.size)

    if found == 0:
        console.print("[yellow]目前沒有符合條件的高信心訊號。[/yellow]")
    else:
        console.print(f"[bold green]共發現 {found} 個訊號[/bold green]")

    if paper:
        # 用最新價更新紙上持倉
        price_map = {}
        for sym in symbols:
            t = collector.fetch_ticker(sym)
            if t and t.get("last"):
                price_map[sym] = float(t["last"])
        paper.update_prices(price_map)
        console.print(f"紙上帳戶: {paper.status()}")


def run_train_ml(cfg: dict):
    """用設定中的第一個幣種訓練 Ensemble"""
    exchange_cfg = cfg.get("exchange", {})
    collector = MarketDataCollector(exchange_id=exchange_cfg.get("name", "binance"))
    symbol = cfg.get("symbols", ["SOL/USDT"])[0]
    df = collector.fetch_ohlcv(symbol, timeframe="4h", limit=500)
    if df.empty:
        console.print("[red]無法取得訓練資料[/red]")
        return
    ml = EnsemblePredictor()
    result = ml.fit(df)
    console.print(result)


def main():
    parser = argparse.ArgumentParser(description="山寨幣訊號獵手")
    parser.add_argument(
        "--mode",
        choices=["scan", "scan-paper", "stats", "learn", "train-ml"],
        default="scan",
    )
    parser.add_argument("--config", default="config/settings.yaml")
    parser.add_argument("--timeframe", default=None)
    args = parser.parse_args()

    cfg = load_config(args.config)
    if args.timeframe:
        cfg["timeframes"] = [args.timeframe]

    if args.mode == "scan":
        run_scan(cfg, paper_mode=False)
    elif args.mode == "scan-paper":
        run_scan(cfg, paper_mode=True)
    elif args.mode == "stats":
        PerformanceTracker().print_summary()
    elif args.mode == "learn":
        HardLearner().print_summary()
    elif args.mode == "train-ml":
        run_train_ml(cfg)


if __name__ == "__main__":
    main()
