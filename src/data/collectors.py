"""市場資料收集 - 重試、備援交易所、穩定 OHLCV"""

from __future__ import annotations

import time
from typing import List, Optional

import ccxt
import pandas as pd
import requests
from loguru import logger


class MarketDataCollector:
    """ccxt 統一介面；失敗時可切換備援交易所"""

    FALLBACKS = ["binance", "bybit", "okx"]

    def __init__(
        self,
        exchange_id: str = "binance",
        api_key: str = "",
        api_secret: str = "",
        testnet: bool = False,
        max_retries: int = 3,
    ):
        self.primary_id = exchange_id
        self.api_key = api_key
        self.api_secret = api_secret
        self.testnet = testnet
        self.max_retries = max_retries
        self.exchange_id = exchange_id
        self.exchange = self._build_exchange(exchange_id)

    def _build_exchange(self, exchange_id: str):
        if not hasattr(ccxt, exchange_id):
            raise ValueError(f"不支援的交易所: {exchange_id}")
        klass = getattr(ccxt, exchange_id)
        params = {
            "enableRateLimit": True,
            "timeout": 20000,
            "options": {"defaultType": "spot"},
        }
        if self.api_key and self.api_secret:
            params["apiKey"] = self.api_key
            params["secret"] = self.api_secret
        ex = klass(params)
        if self.testnet and hasattr(ex, "set_sandbox_mode"):
            try:
                ex.set_sandbox_mode(True)
            except Exception:
                pass
        return ex

    def _retry(self, fn, *args, **kwargs):
        last_err = None
        for attempt in range(1, self.max_retries + 1):
            try:
                return fn(*args, **kwargs)
            except Exception as e:
                last_err = e
                logger.warning(f"重試 {attempt}/{self.max_retries}: {e}")
                time.sleep(min(2 ** attempt, 8))
        raise last_err  # type: ignore

    def _with_fallback_ohlcv(self, symbol: str, timeframe: str, limit: int, since: Optional[int]):
        tried: List[str] = []
        order = [self.primary_id] + [x for x in self.FALLBACKS if x != self.primary_id]
        for ex_id in order:
            tried.append(ex_id)
            try:
                if ex_id != self.exchange_id:
                    self.exchange = self._build_exchange(ex_id)
                    self.exchange_id = ex_id
                raw = self._retry(
                    self.exchange.fetch_ohlcv,
                    symbol,
                    timeframe=timeframe,
                    limit=limit,
                    since=since,
                )
                if raw:
                    return raw
            except Exception as e:
                logger.warning(f"[{ex_id}] OHLCV 失敗 {symbol}: {e}")
        logger.error(f"所有交易所都無法取得 {symbol} OHLCV，已試: {tried}")
        return []

    def fetch_ohlcv(
        self,
        symbol: str,
        timeframe: str = "4h",
        limit: int = 300,
        since: Optional[int] = None,
    ) -> pd.DataFrame:
        try:
            raw = self._with_fallback_ohlcv(symbol, timeframe, limit, since)
            if not raw:
                return pd.DataFrame()
            df = pd.DataFrame(raw, columns=["timestamp", "open", "high", "low", "close", "volume"])
            df["timestamp"] = pd.to_datetime(df["timestamp"], unit="ms", utc=True)
            df = df.drop_duplicates(subset=["timestamp"]).sort_values("timestamp")
            df.set_index("timestamp", inplace=True)
            return df.astype(float)
        except Exception as e:
            logger.error(f"fetch_ohlcv {symbol} {timeframe} 失敗: {e}")
            return pd.DataFrame()

    def _resolve_swap_symbol(self, symbol: str) -> Optional[str]:
        try:
            self.exchange.load_markets()
        except Exception:
            return None
        base = symbol.split("/")[0]
        candidates = [symbol, f"{base}/USDT:USDT"]
        for c in candidates:
            if c in self.exchange.markets:
                return c
        for s in self.exchange.symbols:
            if base in s and "USDT" in s and ":" in s:
                return s
        return None

    def fetch_funding_rate(self, symbol: str) -> Optional[float]:
        try:
            swap = self._resolve_swap_symbol(symbol)
            if not swap:
                return None
            try:
                fr = self.exchange.fetch_funding_rate(swap)
            except Exception:
                self.exchange.options["defaultType"] = "swap"
                fr = self.exchange.fetch_funding_rate(swap)
            return float(fr.get("fundingRate") or 0)
        except Exception as e:
            logger.debug(f"funding {symbol}: {e}")
            return None

    def fetch_open_interest(self, symbol: str) -> Optional[float]:
        try:
            swap = self._resolve_swap_symbol(symbol) or symbol
            oi = self.exchange.fetch_open_interest(swap)
            return float(oi.get("openInterestAmount") or oi.get("openInterestValue") or 0)
        except Exception as e:
            logger.debug(f"OI {symbol}: {e}")
            return None

    def fetch_ticker(self, symbol: str) -> dict:
        try:
            return self._retry(self.exchange.fetch_ticker, symbol)
        except Exception as e:
            logger.error(f"fetch_ticker {symbol}: {e}")
            return {}


def get_fear_greed_index() -> Optional[int]:
    try:
        r = requests.get("https://api.alternative.me/fng/?limit=1", timeout=10)
        r.raise_for_status()
        return int(r.json()["data"][0]["value"])
    except Exception as e:
        logger.warning(f"Fear & Greed 失敗: {e}")
        return None
