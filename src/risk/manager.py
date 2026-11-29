"""風險與部位管理"""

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
    size: float                 # 幣種數量
    notional: float             # 名義價值 (USDT)
    risk_amount: float          # 實際風險金額 (USDT)
    risk_percent: float         # 佔帳戶比例


class RiskManager:
    def __init__(
        self,
        account_balance: float = 10000.0,
        risk_per_trade: float = 0.01,
        max_open_positions: int = 5,
        max_total_risk: float = 0.05,
    ):
        self.account_balance = account_balance
        self.risk_per_trade = risk_per_trade
        self.max_open_positions = max_open_positions
        self.max_total_risk = max_total_risk
        self.open_positions: list[PositionSize] = []

    def calculate_size(self, signal: TradeSignal) -> Optional[PositionSize]:
        """根據 ATR 止損計算合理部位大小"""
        if len(self.open_positions) >= self.max_open_positions:
            return None

        risk_amount = self.account_balance * self.risk_per_trade
        price_risk = abs(signal.entry - signal.stop_loss)

        if price_risk <= 0:
            return None

        size = risk_amount / price_risk
        notional = size * signal.entry

        # 防止名義價值過大（簡易槓桿限制）
        max_notional = self.account_balance * 3  # 最多 3x 槓桿
        if notional > max_notional:
            size = max_notional / signal.entry
            notional = max_notional
            risk_amount = size * price_risk

        return PositionSize(
            symbol=signal.symbol,
            direction=signal.direction,
            entry=signal.entry,
            stop_loss=signal.stop_loss,
            take_profit=signal.take_profit,
            size=round(size, 6),
            notional=round(notional, 2),
            risk_amount=round(risk_amount, 2),
            risk_percent=round(risk_amount / self.account_balance * 100, 2),
        )

    def can_open(self, signal: TradeSignal) -> bool:
        current_risk = sum(p.risk_amount for p in self.open_positions)
        new_risk = self.account_balance * self.risk_per_trade
        return (current_risk + new_risk) / self.account_balance <= self.max_total_risk
