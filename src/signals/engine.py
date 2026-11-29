"""訊號評分引擎 - 多因子共振 + 可接入困難學習權重"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Dict, List, Optional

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
    direction: str
    score: float
    entry: float
    stop_loss: float
    take_profit: float
    risk_reward: float
    atr: float
    reasons: List[str] = field(default_factory=list)
    factors: List[FactorResult] = field(default_factory=list)
    timestamp: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    funding_rate: Optional[float] = None
    confluence: int = 0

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
            "atr": round(self.atr, 6) if self.atr == self.atr else None,
            "reasons": self.reasons,
            "confluence": self.confluence,
            "timestamp": self.timestamp.isoformat(),
            "funding_rate": self.funding_rate,
            "factors": [
                {"name": f.name, "score": round(f.score, 2), "weight": round(f.weight, 3), "reason": f.reason}
                for f in self.factors
            ],
        }


class SignalEngine:
    def __init__(
        self,
        min_score: float = 65.0,
        require_confluence: int = 3,
        atr_sl_mult: float = 1.5,
        atr_tp_mult: float = 3.0,
        min_rr: float = 1.5,
        factor_weights: Optional[Dict[str, float]] = None,
    ):
        self.min_score = min_score
        self.require_confluence = require_confluence
        self.atr_sl_mult = atr_sl_mult
        self.atr_tp_mult = atr_tp_mult
        self.min_rr = min_rr
        self.factor_weights = factor_weights or {}

    def _apply_learned_weights(self, factors: List[FactorResult]) -> List[FactorResult]:
        """把困難學習得到的權重乘到因子上"""
        out = []
        for f in factors:
            w = self.factor_weights.get(f.name)
            if w is not None and w > 0:
                f = FactorResult(name=f.name, score=f.score, reason=f.reason, weight=f.weight * w)
            out.append(f)
        return out

    def evaluate(
        self,
        symbol: str,
        timeframe: str,
        df: pd.DataFrame,
        funding_rate: Optional[float] = None,
    ) -> Optional[TradeSignal]:
        if df is None or len(df) < 50:
            logger.warning(f"{symbol} 資料不足 (rows={0 if df is None else len(df)})")
            return None

        # 用副本，避免污染呼叫端資料
        work = add_all_indicators(df.copy())
        if work["atr"].isna().iloc[-1] or work["close"].isna().iloc[-1]:
            logger.warning(f"{symbol} 指標尚未就緒")
            return None

        row = work.iloc[-1]

        factors: List[FactorResult] = [
            trend_ema(work),
            supertrend_signal(work),
            rsi_momentum(work),
            macd_cross(work),
            volume_breakout(work),
            bollinger_position(work),
            adx_strength(work),
        ]
        factors = self._apply_learned_weights(factors)

        total_weight = sum(max(f.weight, 0.05) for f in factors)
        raw_score = sum(f.score * max(f.weight, 0.05) for f in factors) / total_weight

        funding_factor = funding_filter(funding_rate, raw_score)
        factors.append(funding_factor)
        total_weight = sum(max(f.weight, 0.05) for f in factors)
        raw_score = sum(f.score * max(f.weight, 0.05) for f in factors) / total_weight

        confidence = min(100.0, max(0.0, abs(raw_score)))
        if confidence < self.min_score:
            return None

        direction_sign = 1 if raw_score > 0 else -1
        confluence = sum(1 for f in factors if (f.score * direction_sign) > 15)
        if confluence < self.require_confluence:
            logger.debug(f"{symbol} 共振不足 ({confluence} < {self.require_confluence})")
            return None

        direction = "LONG" if direction_sign > 0 else "SHORT"
        entry = float(row["close"])
        atr_val = float(row["atr"])
        if atr_val <= 0 or entry <= 0:
            return None

        if direction == "LONG":
            stop_loss = entry - self.atr_sl_mult * atr_val
            take_profit = entry + self.atr_tp_mult * atr_val
        else:
            stop_loss = entry + self.atr_sl_mult * atr_val
            take_profit = entry - self.atr_tp_mult * atr_val

        risk = abs(entry - stop_loss)
        reward = abs(take_profit - entry)
        rr = reward / risk if risk > 0 else 0.0
        if rr < self.min_rr:
            return None

        reasons = [f.reason for f in factors if abs(f.score) >= 20]

        return TradeSignal(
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
            confluence=confluence,
        )
