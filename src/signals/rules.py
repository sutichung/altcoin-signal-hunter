"""個別訊號規則定義"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import pandas as pd


@dataclass
class FactorResult:
    name: str
    score: float          # -100 ~ +100，正數偏多、負數偏空
    reason: str
    weight: float = 1.0


def trend_ema(df: pd.DataFrame) -> FactorResult:
    """EMA 多空排列"""
    row = df.iloc[-1]
    ema20, ema50, ema200 = row["ema_20"], row["ema_50"], row["ema_200"]
    close = row["close"]

    if close > ema20 > ema50 > ema200:
        return FactorResult("EMA_Trend", 80, "完美多頭排列 (Close > EMA20 > EMA50 > EMA200)")
    if close < ema20 < ema50 < ema200:
        return FactorResult("EMA_Trend", -80, "完美空頭排列 (Close < EMA20 < EMA50 < EMA200)")
    if close > ema50 > ema200:
        return FactorResult("EMA_Trend", 40, "中期多頭 (Close > EMA50 > EMA200)")
    if close < ema50 < ema200:
        return FactorResult("EMA_Trend", -40, "中期空頭 (Close < EMA50 < EMA200)")
    return FactorResult("EMA_Trend", 0, "EMA 無明確方向")


def supertrend_signal(df: pd.DataFrame) -> FactorResult:
    row = df.iloc[-1]
    prev = df.iloc[-2]
    direction = row["supertrend_dir"]
    flipped = direction != prev["supertrend_dir"]

    if direction == 1 and flipped:
        return FactorResult("Supertrend", 70, "Supertrend 翻多", weight=1.2)
    if direction == -1 and flipped:
        return FactorResult("Supertrend", -70, "Supertrend 翻空", weight=1.2)
    if direction == 1:
        return FactorResult("Supertrend", 30, "Supertrend 維持多頭")
    return FactorResult("Supertrend", -30, "Supertrend 維持空頭")


def rsi_momentum(df: pd.DataFrame) -> FactorResult:
    row = df.iloc[-1]
    rsi = row["rsi"]
    prev_rsi = df.iloc[-2]["rsi"]

    # 超賣反彈
    if rsi < 30 and rsi > prev_rsi:
        return FactorResult("RSI", 60, f"RSI 超賣反彈 ({rsi:.1f})")
    if rsi > 70 and rsi < prev_rsi:
        return FactorResult("RSI", -60, f"RSI 超買回落 ({rsi:.1f})")
    if 40 < rsi < 60:
        return FactorResult("RSI", 0, f"RSI 中性 ({rsi:.1f})")
    if rsi >= 55:
        return FactorResult("RSI", 25, f"RSI 偏多 ({rsi:.1f})")
    return FactorResult("RSI", -25, f"RSI 偏空 ({rsi:.1f})")


def macd_cross(df: pd.DataFrame) -> FactorResult:
    row = df.iloc[-1]
    prev = df.iloc[-2]
    hist = row["macd_hist"]
    prev_hist = prev["macd_hist"]

    if prev_hist < 0 and hist > 0:
        return FactorResult("MACD", 65, "MACD 柱體翻正 (金叉)", weight=1.1)
    if prev_hist > 0 and hist < 0:
        return FactorResult("MACD", -65, "MACD 柱體翻負 (死叉)", weight=1.1)
    if hist > 0:
        return FactorResult("MACD", 20, "MACD 柱體為正")
    return FactorResult("MACD", -20, "MACD 柱體為負")


def volume_breakout(df: pd.DataFrame) -> FactorResult:
    row = df.iloc[-1]
    vol = row["volume"]
    vol_sma = row["volume_sma"]
    close = row["close"]
    open_ = row["open"]

    if vol > vol_sma * 1.8:
        if close > open_:
            return FactorResult("Volume", 50, f"放量上漲 (量為均量 {vol/vol_sma:.1f}x)")
        else:
            return FactorResult("Volume", -50, f"放量下跌 (量為均量 {vol/vol_sma:.1f}x)")
    return FactorResult("Volume", 0, "成交量正常")


def bollinger_position(df: pd.DataFrame) -> FactorResult:
    row = df.iloc[-1]
    close = row["close"]
    upper, mid, lower = row["bb_upper"], row["bb_mid"], row["bb_lower"]

    if close > upper:
        return FactorResult("Bollinger", -40, "價格突破布林上軌 (可能過熱)")
    if close < lower:
        return FactorResult("Bollinger", 40, "價格跌破布林下軌 (可能超賣)")
    if close > mid:
        return FactorResult("Bollinger", 15, "價格在布林中軌上方")
    return FactorResult("Bollinger", -15, "價格在布林中軌下方")


def adx_strength(df: pd.DataFrame) -> FactorResult:
    """ADX 只衡量趨勢強度，不給方向，但可用來加權其他訊號"""
    adx_val = df.iloc[-1]["adx"]
    if adx_val > 25:
        return FactorResult("ADX", 20, f"趨勢強度足夠 (ADX={adx_val:.1f})", weight=0.8)
    if adx_val < 15:
        return FactorResult("ADX", -10, f"盤整市 (ADX={adx_val:.1f})，訊號可靠性降低", weight=0.5)
    return FactorResult("ADX", 0, f"ADX 中性 ({adx_val:.1f})")


def funding_filter(funding: Optional[float], direction_bias: float) -> FactorResult:
    """資金費率過濾：避免在極端擁擠時追單"""
    if funding is None:
        return FactorResult("Funding", 0, "無資金費率資料")

    # funding 為正 → 多頭付空頭（多頭擁擠）
    if funding > 0.0008 and direction_bias > 0:
        return FactorResult("Funding", -50, f"資金費率偏高 ({funding*100:.3f}%)，多頭擁擠，降低做多信心", weight=1.3)
    if funding < -0.0005 and direction_bias < 0:
        return FactorResult("Funding", 50, f"資金費率偏低 ({funding*100:.3f}%)，空頭擁擠，降低做空信心", weight=1.3)
    if abs(funding) < 0.0002:
        return FactorResult("Funding", 10, f"資金費率中性 ({funding*100:.3f}%)")
    return FactorResult("Funding", 0, f"資金費率 {funding*100:.3f}%")
