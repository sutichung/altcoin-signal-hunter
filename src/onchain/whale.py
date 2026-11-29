"""鏈上巨鯨與 Smart Money 訊號（公開 API 版本）

說明：
- 使用免費/公開端點取得交易所流入流出、大額轉帳代理指標
- 真正的 Smart Money 標籤需要付費資料源（Nansen、Arkham 等），此處提供可擴充介面
- 預設整合：Blockchain.com / 簡化版大額異動代理 + 可選自訂 webhook
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

import requests
from loguru import logger


@dataclass
class WhaleAlert:
    symbol: str
    direction: str          # INFLOW / OUTFLOW / ACCUMULATION / DISTRIBUTION
    amount_usd: float
    score: float            # -100 ~ +100（正=利多）
    reason: str
    source: str


class WhaleWatcher:
    """巨鯨與資金流向監控"""

    def __init__(self, timeout: int = 12):
        self.timeout = timeout

    def fetch_exchange_flows_proxy(self, symbol: str = "BTC") -> Optional[WhaleAlert]:
        """用公開 API 做簡化版資金流向代理。

        注意：免費端點資料有限，正式環境建議換成 Glassnode / CryptoQuant / Arkham。
        """
        # 範例：使用 blockchain.info 未確認交易量等粗指標作為占位
        # 實務上應替換為真實 exchange flow API
        try:
            # 占位邏輯：若未來接入真實 API，在此替換
            # 目前回傳中性，避免假訊號
            return WhaleAlert(
                symbol=symbol,
                direction="NEUTRAL",
                amount_usd=0,
                score=0,
                reason="鏈上資料源未設定（請接入 Glassnode/CryptoQuant/Arkham API）",
                source="placeholder",
            )
        except Exception as e:
            logger.warning(f"鏈上資料取得失敗: {e}")
            return None

    def score_from_funding_and_oi(
        self,
        funding: Optional[float],
        oi_change_pct: Optional[float],
        price_change_pct: Optional[float],
    ) -> Optional[WhaleAlert]:
        """用資金費率 + OI 變化推估槓桿資金行為（衍生品 Smart Money 代理）"""
        if funding is None or oi_change_pct is None or price_change_pct is None:
            return None

        # 價格上漲 + OI 增加 + funding 上升 → 新增多頭槓桿（可能過熱）
        # 價格上漲 + OI 下降 → 空頭回補
        # 價格下跌 + OI 增加 → 新增多空槓桿（可能續跌）
        score = 0.0
        reasons = []

        if price_change_pct > 1 and oi_change_pct > 3 and funding > 0.0003:
            score = -35
            reasons.append("價格↑ + OI↑ + Funding↑ → 多頭槓桿堆積（謹慎追多）")
        elif price_change_pct > 1 and oi_change_pct < -2:
            score = 40
            reasons.append("價格↑ + OI↓ → 空頭回補，偏多健康")
        elif price_change_pct < -1 and oi_change_pct > 3 and funding < -0.0002:
            score = 30
            reasons.append("價格↓ + OI↑ + Funding 偏負 → 空頭槓桿堆積，注意軋空")
        elif price_change_pct < -1 and oi_change_pct < -2:
            score = -25
            reasons.append("價格↓ + OI↓ → 多頭平倉，偏空")
        else:
            return None

        return WhaleAlert(
            symbol="PERP",
            direction="LEVERAGE_FLOW",
            amount_usd=0,
            score=score,
            reason="; ".join(reasons),
            source="funding_oi_proxy",
        )

    def aggregate_score(self, alerts: List[WhaleAlert]) -> float:
        if not alerts:
            return 0.0
        return sum(a.score for a in alerts) / len(alerts)
