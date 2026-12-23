"""風險與部位管理：每筆、總風險及持倉數均採 fail-closed。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

from src.signals.engine import TradeSignal


@dataclass
class PositionSize:
    symbol: str
    direction: str
    entry: float
    stop_loss: float
    take_profit: float
    size: float
    notional: float
    risk_amount: float
    risk_percent: float


class RiskManager:
    def __init__(
        self,
        account_balance: float = 10000.0,
        risk_per_trade: float = 0.01,
        max_open_positions: int = 5,
        max_total_risk: float = 0.05,
        max_leverage: float = 3.0,
    ):
        self.account_balance = float(account_balance)
        self.risk_per_trade = float(risk_per_trade)
        self.max_open_positions = int(max_open_positions)
        self.max_total_risk = float(max_total_risk)
        self.max_leverage = float(max_leverage)
        self.open_positions: list[PositionSize] = []

    @property
    def current_risk(self) -> float:
        return sum(max(0.0, p.risk_amount) for p in self.open_positions)

    def register_open_position(
        self, symbol: str, direction: str, entry: float,
        stop_loss: float, take_profit: float, size: float,
    ) -> bool:
        """將已存在的持倉納入風險帳；同幣種不重複計算。"""
        if any(p.symbol == symbol for p in self.open_positions):
            return False
        values = (entry, stop_loss, take_profit, size)
        if not all(v is not None and float(v) > 0 for v in values):
            return False
        notional = float(entry) * float(size)
        risk_amount = abs(float(entry) - float(stop_loss)) * float(size)
        self.open_positions.append(PositionSize(
            symbol=symbol, direction=direction, entry=float(entry),
            stop_loss=float(stop_loss), take_profit=float(take_profit),
            size=float(size), notional=notional, risk_amount=risk_amount,
            risk_percent=(risk_amount / self.account_balance * 100)
            if self.account_balance > 0 else 0.0,
        ))
        return True

    def can_open(self, signal: TradeSignal) -> bool:
        """檢查持倉數、重複標的及總風險。"""
        if self.account_balance <= 0 or self.max_open_positions <= 0:
            return False
        if len(self.open_positions) >= self.max_open_positions:
            return False
        if any(p.symbol == signal.symbol for p in self.open_positions):
            return False
        return self.current_risk < self.account_balance * self.max_total_risk

    def calculate_size(self, signal: TradeSignal) -> Optional[PositionSize]:
        """依剩餘總風險預算計算部位；核准後立即保留風險額度。"""
        if not self.can_open(signal):
            return None
        try:
            entry, stop_loss, take_profit = (
                float(signal.entry), float(signal.stop_loss), float(signal.take_profit)
            )
        except (TypeError, ValueError, AttributeError):
            return None
        if not all(x > 0 and x < float("inf") for x in (entry, stop_loss, take_profit)):
            return None
        if signal.direction == "LONG" and not stop_loss < entry < take_profit:
            return None
        if signal.direction == "SHORT" and not take_profit < entry < stop_loss:
            return None
        if signal.direction not in ("LONG", "SHORT"):
            return None

        price_risk = abs(entry - stop_loss)
        if price_risk <= 0:
            return None
        remaining_budget = self.account_balance * self.max_total_risk - self.current_risk
        risk_amount = min(self.account_balance * self.risk_per_trade, remaining_budget)
        if risk_amount <= 0:
            return None

        size = risk_amount / price_risk
        max_notional = self.account_balance * self.max_leverage
        notional = size * entry
        if max_notional <= 0:
            return None
        if notional > max_notional:
            size = max_notional / entry
            notional = max_notional
            risk_amount = size * price_risk
        if size <= 0 or risk_amount <= 0:
            return None

        position = PositionSize(
            symbol=signal.symbol, direction=signal.direction, entry=entry,
            stop_loss=stop_loss, take_profit=take_profit,
            size=round(size, 8), notional=round(notional, 2),
            risk_amount=round(risk_amount, 2),
            risk_percent=round(risk_amount / self.account_balance * 100, 2),
        )
        self.open_positions.append(position)
        return position
