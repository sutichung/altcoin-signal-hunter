"""特徵工程：把 OHLCV + 指標轉成 ML 可用特徵"""

from __future__ import annotations

import numpy as np
import pandas as pd

from src.data.indicators import add_all_indicators


FEATURE_COLS = [
    "ret_1", "ret_3", "ret_6", "ret_12",
    "rsi", "rsi_slope",
    "macd_hist", "macd_hist_slope",
    "atr_pct",
    "bb_pos",
    "vol_ratio",
    "ema_spread_20_50",
    "ema_spread_50_200",
    "supertrend_dir",
    "adx",
    "close_vs_ema20",
    "close_vs_ema50",
]


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """從原始 OHLCV 產生特徵矩陣"""
    d = add_all_indicators(df.copy())
    close = d["close"]

    d["ret_1"] = close.pct_change(1)
    d["ret_3"] = close.pct_change(3)
    d["ret_6"] = close.pct_change(6)
    d["ret_12"] = close.pct_change(12)

    d["rsi_slope"] = d["rsi"].diff(3)
    d["macd_hist_slope"] = d["macd_hist"].diff(3)
    d["atr_pct"] = d["atr"] / close
    d["bb_pos"] = (close - d["bb_lower"]) / (d["bb_upper"] - d["bb_lower"]).replace(0, np.nan)
    d["vol_ratio"] = d["volume"] / d["volume_sma"].replace(0, np.nan)
    d["ema_spread_20_50"] = (d["ema_20"] - d["ema_50"]) / close
    d["ema_spread_50_200"] = (d["ema_50"] - d["ema_200"]) / close
    d["close_vs_ema20"] = (close - d["ema_20"]) / close
    d["close_vs_ema50"] = (close - d["ema_50"]) / close

    out = d[FEATURE_COLS].replace([np.inf, -np.inf], np.nan).dropna()
    return out


def make_labels(df: pd.DataFrame, horizon: int = 6, threshold: float = 0.015) -> pd.Series:
    """未來 horizon 根 K 線的報酬，轉成三分類：1=漲、0=平、-1=跌"""
    future_ret = df["close"].shift(-horizon) / df["close"] - 1
    labels = pd.Series(0, index=df.index)
    labels[future_ret > threshold] = 1
    labels[future_ret < -threshold] = -1
    return labels
