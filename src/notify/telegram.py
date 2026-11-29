"""Telegram 通知模組"""

from __future__ import annotations

import requests
from loguru import logger

from src.signals.engine import TradeSignal


class TelegramNotifier:
    def __init__(self, bot_token: str, chat_id: str):
        self.bot_token = bot_token
        self.chat_id = chat_id
        self.base_url = f"https://api.telegram.org/bot{bot_token}"

    def _send(self, text: str, parse_mode: str = "HTML") -> bool:
        if not self.bot_token or not self.chat_id:
            logger.warning("Telegram 未設定 token/chat_id，跳過通知")
            return False
        try:
            r = requests.post(
                f"{self.base_url}/sendMessage",
                json={
                    "chat_id": self.chat_id,
                    "text": text,
                    "parse_mode": parse_mode,
                    "disable_web_page_preview": True,
                },
                timeout=15,
            )
            r.raise_for_status()
            return True
        except Exception as e:
            logger.error(f"Telegram 發送失敗: {e}")
            return False

    def send_signal(self, signal: TradeSignal, position_info: str = "") -> bool:
        emoji = "🟢" if signal.direction == "LONG" else "🔴"
        text = (
            f"{emoji} <b>{signal.direction}</b> <code>{signal.symbol}</code> ({signal.timeframe})\n\n"
            f"信心分數: <b>{signal.score:.1f}</b>/100\n"
            f"進場: <code>{signal.entry:.6g}</code>\n"
            f"止損: <code>{signal.stop_loss:.6g}</code>\n"
            f"止盈: <code>{signal.take_profit:.6g}</code>\n"
            f"R:R = 1:{signal.risk_reward:.2f}\n"
        )
        if signal.funding_rate is not None:
            text += f"資金費率: {signal.funding_rate*100:.4f}%\n"
        if position_info:
            text += f"\n{position_info}\n"
        text += "\n<b>觸發理由</b>\n"
        for r in signal.reasons[:6]:
            text += f"• {r}\n"
        text += f"\n⏰ {signal.timestamp.strftime('%Y-%m-%d %H:%M UTC')}"
        return self._send(text)

    def send_text(self, text: str) -> bool:
        return self._send(text)
