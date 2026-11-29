"""市場資料收集模組 - 支援多交易所"""

from __future__ import annotations

from typing import Optional

import ccxt
import pandas as pd
from loguru import logger


class MarketDataCollector:
    """使用 ccxt 統一介面抓取 OHLCV、資金費率、未平倉等資料"""

    def __init__(self, exchange_id: str = "binance", api_key: str = "", api_secret: str = "", testnet: bool = False):
        exchange_class = getattr(ccxt, exchange_id)
        params = {"enableRateLimit": True}
        if api_key and api_secret:
            params["apiKey"] = api_key
            params["secret"] = api_secret
        if testnet and hasattr(exchange_class, "set_sandbox_mode"):
            self.exchange = exchange_class(params)
            self.exchange.set_sandbox_mode(True)
        else:
            self.exchange = exchange_class(params)
        self.exchange_id = exchange_id

    def fetch_ohlcv(
        self,
        symbol: str,
        timeframe: str = "4h",
        limit: int = 300,
        since: Optional[int] = None,
    ) -> pd.DataFrame:
        """取得 OHLCV 資料，回傳標準 DataFrame"""
        try:
            raw = self.exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit, since=since)
            df = pd.DataFrame(raw, columns=["timestamp", "open", "high", "low", "close", "volume"])
            df["timestamp"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True)
            df.set_index("timestamp", inplace=True)
            return df.astype(float)
        except Exception as e:
            logger.error(f"[{self.exchange_id}] fetch_ohlcv {symbol} {timeframe} 失敗: {e}")
            return pd.DataFrame()

    def fetch_funding_rate(self, symbol: str) -> Optional[float]:
        """取得當前資金費率（合約）"""
        try:
            # 多數交易所需要把 /USDT 改成 /USDT:USDT 或對應合約符號
            market = self.exchange.market(symbol) if symbol in self.exchange.markets else None
            if market is None:
                # 嘗試自動找合約
                self.exchange.load_markets()
                candidates = [s for s in self.exchange.symbols if symbol.split("/")[0] in s and ":" in s]
                if not candidates:
                    return None
                symbol = candidates[0]

            fr = self.exchange.fetch_funding_rate(symbol)
            return float(fr.get("fundingRate", 0))
        except Exception as e:
            logger.warning(f"無法取得 {symbol} 資金費率: {e}")
            return None

    def fetch_open_interest(self, symbol: str) -> Optional[float]:
        """取得未平倉合約量"""
        try:
            oi = self.exchange.fetch_open_interest(symbol)
            return float(oi.get("openInterestAmount") or oi.get("openInterestValue") or 0)
        except Exception as e:
            logger.warning(f"無法取得 {symbol} OI: {e}")
            return None

    def fetch_ticker(self, symbol: str) -> dict:
        try:
            return self.exchange.fetch_ticker(symbol)
        except Exception as e:
            logger.error(f"fetch_ticker {symbol} 失敗: {e}")
            return {}


def get_fear_greed_index() -> Optional[int]:
    """從 alternative.me 取得恐懼貪婪指數"""
    import requests

    try:
        r = requests.get("https://api.alternative.me/fng/?limit=1", timeout=10)
        data = r.json()
        return int(data["data"][0]["value"])
    except Exception as e:
        logger.warning(f"取得 Fear & Greed 失敗: {e}")
        return None
