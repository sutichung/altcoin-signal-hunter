"""Discord Webhook 通知模組"""

from __future__ import annotations

import requests
from loguru import logger

from src.signals.engine import TradeSignal


class DiscordNotifier:
    def __init__(self, webhook_url: str):
        self.webhook_url = webhook_url

    def send_signal(self, signal: TradeSignal, position_info: str = "") -> bool:
        if not self.webhook_url:
            logger.warning("Discord webhook 未設定，跳過通知")
            return False

        color = 0x00FF00 if signal.direction == "LONG" else 0xFF0000
        fields = [
            {"name": "信心分數", "value": f"{signal.score:.1f}/100", "inline": True},
            {"name": "進場", "value": f"`{signal.entry:.6g}`", "inline": True},
            {"name": "R:R", "value": f"1:{signal.risk_reward:.2f}", "inline": True},
            {"name": "止損", "value": f"`{signal.stop_loss:.6g}`", "inline": True},
            {"name": "止盈", "value": f"`{signal.take_profit:.6g}`", "inline": True},
        ]
        if signal.funding_rate is not None:
            fields.append({"name": "資金費率", "value": f"{signal.funding_rate*100:.4f}%", "inline": True})

        reasons = "\n".join(f"• {r}" for r in signal.reasons[:6]) or "—"
        embed = {
            "title": f"{signal.direction} {signal.symbol} ({signal.timeframe})",
            "color": color,
            "fields": fields,
            "description": f"**觸發理由**\n{reasons}\n\n{position_info}",
            "footer": {"text": signal.timestamp.strftime("%Y-%m-%d %H:%M UTC")},
        }

        try:
            r = requests.post(self.webhook_url, json={"embeds": [embed]}, timeout=15)
            r.raise_for_status()
            return True
        except Exception as e:
            logger.error(f"Discord 發送失敗: {e}")
            return False
