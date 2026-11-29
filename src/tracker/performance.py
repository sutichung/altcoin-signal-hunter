"""訊號績效追蹤與統計"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional

from loguru import logger


@dataclass
class ClosedTrade:
    symbol: str
    direction: str
    entry: float
    exit: float
    stop_loss: float
    take_profit: float
    pnl_pct: float
    pnl_abs: float
    result: str                 # "WIN" | "LOSS" | "BE"
    entry_time: str
    exit_time: str
    score: float
    reasons: List[str] = field(default_factory=list)


class PerformanceTracker:
    def __init__(self, storage_path: str = "data/trades.json"):
        self.storage_path = Path(storage_path)
        self.storage_path.parent.mkdir(parents=True, exist_ok=True)
        self.trades: List[ClosedTrade] = []
        self._load()

    def _load(self):
        if self.storage_path.exists():
            try:
                data = json.loads(self.storage_path.read_text(encoding="utf-8"))
                self.trades = [ClosedTrade(**t) for t in data]
            except Exception as e:
                logger.warning(f"載入交易紀錄失敗: {e}")

    def _save(self):
        self.storage_path.write_text(
            json.dumps([asdict(t) for t in self.trades], ensure_ascii=False, indent=2),
            encoding="utf-8",
        )

    def record(
        self,
        symbol: str,
        direction: str,
        entry: float,
        exit_price: float,
        stop_loss: float,
        take_profit: float,
        entry_time: datetime,
        exit_time: datetime,
        score: float,
        reasons: Optional[List[str]] = None,
        size: float = 1.0,
    ):
        if direction == "LONG":
            pnl_pct = (exit_price - entry) / entry * 100
        else:
            pnl_pct = (entry - exit_price) / entry * 100

        pnl_abs = pnl_pct / 100 * entry * size

        if pnl_pct > 0.05:
            result = "WIN"
        elif pnl_pct < -0.05:
            result = "LOSS"
        else:
            result = "BE"

        trade = ClosedTrade(
            symbol=symbol,
            direction=direction,
            entry=entry,
            exit=exit_price,
            stop_loss=stop_loss,
            take_profit=take_profit,
            pnl_pct=round(pnl_pct, 3),
            pnl_abs=round(pnl_abs, 4),
            result=result,
            entry_time=entry_time.isoformat(),
            exit_time=exit_time.isoformat(),
            score=score,
            reasons=reasons or [],
        )
        self.trades.append(trade)
        self._save()
        logger.info(f"記錄交易: {symbol} {direction} → {result} ({pnl_pct:+.2f}%)")

    def summary(self) -> dict:
        if not self.trades:
            return {"total": 0, "message": "尚無交易紀錄"}

        wins = [t for t in self.trades if t.result == "WIN"]
        losses = [t for t in self.trades if t.result == "LOSS"]
        total = len(self.trades)
        win_rate = len(wins) / total * 100 if total else 0

        avg_win = sum(t.pnl_pct for t in wins) / len(wins) if wins else 0
        avg_loss = sum(t.pnl_pct for t in losses) / len(losses) if losses else 0
        expectancy = (win_rate / 100 * avg_win) + ((100 - win_rate) / 100 * avg_loss)

        total_pnl = sum(t.pnl_pct for t in self.trades)

        return {
            "total_trades": total,
            "wins": len(wins),
            "losses": len(losses),
            "win_rate": round(win_rate, 2),
            "avg_win_pct": round(avg_win, 3),
            "avg_loss_pct": round(avg_loss, 3),
            "expectancy_pct": round(expectancy, 3),
            "total_pnl_pct": round(total_pnl, 2),
            "best_trade": max(self.trades, key=lambda t: t.pnl_pct).pnl_pct if self.trades else 0,
            "worst_trade": min(self.trades, key=lambda t: t.pnl_pct).pnl_pct if self.trades else 0,
        }

    def print_summary(self):
        s = self.summary()
        if s.get("total_trades", 0) == 0:
            print("尚無交易紀錄")
            return

        print("\n========== 績效摘要 ==========")
        print(f"總交易數   : {s['total_trades']}")
        print(f"勝 / 負    : {s['wins']} / {s['losses']}")
        print(f"勝率       : {s['win_rate']:.1f}%")
        print(f"平均獲利   : {s['avg_win_pct']:+.2f}%")
        print(f"平均虧損   : {s['avg_loss_pct']:+.2f}%")
        print(f"期望值     : {s['expectancy_pct']:+.2f}%")
        print(f"累計損益   : {s['total_pnl_pct']:+.2f}%")
        print(f"最佳單筆   : {s['best_trade']:+.2f}%")
        print(f"最差單筆   : {s['worst_trade']:+.2f}%")
        print("==============================\n")
