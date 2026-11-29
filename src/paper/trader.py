"""紙上交易模擬器：用即時價格模擬進場/出場，不碰真實資金"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

from loguru import logger

from src.signals.engine import TradeSignal
from src.tracker.performance import PerformanceTracker
from src.learning.hard_learner import HardLearner


@dataclass
class PaperPosition:
    id: str
    symbol: str
    direction: str
    entry: float
    stop_loss: float
    take_profit: float
    size: float
    score: float
    factors: List[dict] = field(default_factory=list)
    entry_time: str = ""
    status: str = "OPEN"  # OPEN / CLOSED


class PaperTrader:
    def __init__(
        self,
        initial_balance: float = 10000.0,
        storage_path: str = "data/paper_trades.json",
        tracker: Optional[PerformanceTracker] = None,
        learner: Optional[HardLearner] = None,
    ):
        self.balance = initial_balance
        self.initial_balance = initial_balance
        self.storage_path = Path(storage_path)
        self.storage_path.parent.mkdir(parents=True, exist_ok=True)
        self.positions: Dict[str, PaperPosition] = {}
        self.closed_count = 0
        self.tracker = tracker or PerformanceTracker()
        self.learner = learner or HardLearner()
        self._load()

    def _load(self):
        if not self.storage_path.exists():
            return
        try:
            data = json.loads(self.storage_path.read_text(encoding="utf-8"))
            self.balance = data.get("balance", self.initial_balance)
            for p in data.get("positions", []):
                pos = PaperPosition(**p)
                if pos.status == "OPEN":
                    self.positions[pos.id] = pos
        except Exception as e:
            logger.warning(f"紙上交易載入失敗: {e}")

    def _save(self):
        payload = {
            "balance": self.balance,
            "positions": [asdict(p) for p in self.positions.values()],
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
        self.storage_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def open_from_signal(self, signal: TradeSignal, size: float) -> Optional[PaperPosition]:
        pid = f"{signal.symbol}_{signal.timestamp.strftime('%Y%m%d%H%M%S')}"
        if any(p.symbol == signal.symbol and p.status == "OPEN" for p in self.positions.values()):
            logger.info(f"已有 {signal.symbol} 持倉，跳過重複開倉")
            return None

        factors = [{"name": f.name, "score": f.score, "weight": f.weight} for f in signal.factors]
        pos = PaperPosition(
            id=pid,
            symbol=signal.symbol,
            direction=signal.direction,
            entry=signal.entry,
            stop_loss=signal.stop_loss,
            take_profit=signal.take_profit,
            size=size,
            score=signal.score,
            factors=factors,
            entry_time=signal.timestamp.isoformat(),
        )
        self.positions[pid] = pos
        self._save()
        logger.info(f"紙上開倉: {signal.direction} {signal.symbol} @ {signal.entry}")
        return pos

    def update_prices(self, price_map: Dict[str, float]):
        """用最新價格檢查止盈/止損"""
        to_close = []
        for pid, pos in self.positions.items():
            if pos.status != "OPEN":
                continue
            price = price_map.get(pos.symbol)
            if price is None:
                continue

            hit = False
            exit_price = price
            if pos.direction == "LONG":
                if price <= pos.stop_loss:
                    hit, exit_price = True, pos.stop_loss
                elif price >= pos.take_profit:
                    hit, exit_price = True, pos.take_profit
            else:
                if price >= pos.stop_loss:
                    hit, exit_price = True, pos.stop_loss
                elif price <= pos.take_profit:
                    hit, exit_price = True, pos.take_profit

            if hit:
                to_close.append((pid, exit_price))

        for pid, exit_price in to_close:
            self._close(pid, exit_price)

    def _close(self, pid: str, exit_price: float):
        pos = self.positions.get(pid)
        if not pos or pos.status != "OPEN":
            return

        if pos.direction == "LONG":
            pnl_pct = (exit_price - pos.entry) / pos.entry * 100
        else:
            pnl_pct = (pos.entry - exit_price) / pos.entry * 100

        pnl_abs = pnl_pct / 100 * pos.entry * pos.size
        self.balance += pnl_abs
        pos.status = "CLOSED"
        self.closed_count += 1

        result = "WIN" if pnl_pct > 0.05 else ("LOSS" if pnl_pct < -0.05 else "BE")
        entry_dt = datetime.fromisoformat(pos.entry_time.replace("Z", "+00:00"))
        now = datetime.now(timezone.utc)

        self.tracker.record(
            symbol=pos.symbol,
            direction=pos.direction,
            entry=pos.entry,
            exit_price=exit_price,
            stop_loss=pos.stop_loss,
            take_profit=pos.take_profit,
            entry_time=entry_dt,
            exit_time=now,
            score=pos.score,
            size=pos.size,
        )

        self.learner.record_trade_outcome(
            factors=pos.factors,
            result=result,
            pnl_pct=pnl_pct,
            symbol=pos.symbol,
        )

        del self.positions[pid]
        self._save()
        logger.info(f"紙上平倉: {pos.symbol} {result} {pnl_pct:+.2f}% | 餘額 {self.balance:.2f}")

    def status(self) -> dict:
        return {
            "balance": round(self.balance, 2),
            "equity_change_pct": round((self.balance / self.initial_balance - 1) * 100, 2),
            "open_positions": len(self.positions),
            "positions": [asdict(p) for p in self.positions.values()],
        }
