"""訊號評分引擎 - 整合多因子並產出完整交易建議"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import List, Optional

import pandas as pd
from loguru import logger

from src.data.indicators import add_all_indicators
from src.signals.rules import (
    FactorResult,
    adx_strength,
    bollinger_position,
    funding_filter,
    macd_cross,
    rsi_momentum,
    supertrend_signal,
    trend_ema,
    volume_breakout,
)


@dataclass
class TradeSignal:
    symbol: str
    timeframe: str
    direction: str                  # "LONG" | "SHORT" | "NEUTRAL"
    score: float                    # 0-100 信心分數
    entry: float
    stop_loss: float
    take_profit: float
    risk_reward: float
    atr: float
    reasons: List[str] = field(default_factory=list)
    factors: List[FactorResult] = field(default_factory=list)
    timestamp: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    funding_rate: Optional[float] = None

    def to_dict(self) -> dict:
        return {
            "symbol": self.symbol,
            "timeframe": self.timeframe,
            "direction": self.direction,
            "score": round(self.score, 1),
            "entry": self.entry,
            "stop_loss": self.stop_loss,
            "take_profit": self.take_profit,
            "risk_reward": round(self.risk_reward, 2),
            "atr": round(self.atr, 6),
            "reasons": self.reasons,
            "timestamp": self.timestamp.isoformat(),
            "funding_rate": self.funding_rate,
        }


class SignalEngine:
    def __init__(
        self,
        min_score: float = 65.0,
        require_confluence: int = 3,
        atr_sl_mult: float = 1.5,
        atr_tp_mult: float = 3.0,
        min_rr: float = 1.5,
    ):
        self.min_score = min_score
        self.require_confluence = require_confluence
        self.atr_sl_mult = atr_sl_mult
        self.atr_tp_mult = atr_tp_mult
        self.min_rr = min_rr

    def evaluate(
        self,
        symbol: str,
        timeframe: str,
        df: pd.DataFrame,
        funding_rate: Optional[float] = None,
    ) -> Optional[TradeSignal]:
        if df is None or len(df) < 50:
            logger.warning(f"{symbol} 資料不足")
            return None

        df = add_all_indicators(df)
        row = df.iloc[-1]

        # 收集所有因子
        factors: List[FactorResult] = [
            trend_ema(df),
            supertrend_signal(df),
            rsi_momentum(df),
            macd_cross(df),
            volume_breakout(df),
            bollinger_position(df),
            adx_strength(df),
        ]

        # 初步加權平均決定方向偏見
        total_weight = sum(f.weight for f in factors)
        raw_score = sum(f.score * f.weight for f in factors) / total_weight if total_weight else 0

        # 資金費率過濾
        funding_factor = funding_filter(funding_rate, raw_score)
        factors.append(funding_factor)
        total_weight = sum(f.weight for f in factors)
        raw_score = sum(f.score * f.weight for f in factors) / total_weight

        # 轉換成 0-100 信心分數
        confidence = min(100.0, max(0.0, abs(raw_score)))

        if confidence < self.min_score:
            return None

        # 計算有多少個同向因子
        direction_sign = 1 if raw_score > 0 else -1
        confluence = sum(1 for f in factors if (f.score * direction_sign) > 15)

        if confluence < self.require_confluence:
            logger.debug(f"{symbol} 共振不足 ({confluence} < {self.require_confluence})")
            return None

        direction = "LONG" if direction_sign > 0 else "SHORT"
        entry = float(row["close"])
        atr_val = float(row["atr"])

        if direction == "LONG":
            stop_loss = entry - self.atr_sl_mult * atr_val
            take_profit = entry + self.atr_tp_mult * atr_val
        else:
            stop_loss = entry + self.atr_sl_mult * atr_val
            take_profit = entry - self.atr_tp_mult * atr_val

        risk = abs(entry - stop_loss)
        reward = abs(take_profit - entry)
        rr = reward / risk if risk > 0 else 0

        if rr < self.min_rr:
            logger.debug(f"{symbol} R:R 不足 ({rr:.2f} < {self.min_rr})")
            return None

        reasons = [f.reason for f in factors if abs(f.score) >= 20]

        signal = TradeSignal(
            symbol=symbol,
            timeframe=timeframe,
            direction=direction,
            score=confidence,
            entry=entry,
            stop_loss=stop_loss,
            take_profit=take_profit,
            risk_reward=rr,
            atr=atr_val,
            reasons=reasons,
            factors=factors,
            funding_rate=funding_rate,
        )
        return signal
