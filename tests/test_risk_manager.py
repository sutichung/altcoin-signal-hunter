"""Regression tests for the risk gate."""
import unittest
from types import SimpleNamespace

from src.risk.manager import RiskManager


def signal(symbol="BTC/USDT", direction="LONG", entry=100.0, stop=98.0, target=104.0):
    return SimpleNamespace(
        symbol=symbol,
        direction=direction,
        entry=entry,
        stop_loss=stop,
        take_profit=target,
    )


class RiskManagerTests(unittest.TestCase):
    def test_total_risk_budget_caps_new_positions(self):
        risk = RiskManager(
            account_balance=10_000,
            risk_per_trade=0.02,
            max_open_positions=5,
            max_total_risk=0.03,
        )
        first = risk.calculate_size(signal("BTC/USDT"))
        second = risk.calculate_size(signal("ETH/USDT"))
        third = risk.calculate_size(signal("SOL/USDT"))

        self.assertIsNotNone(first)
        self.assertIsNotNone(second)
        self.assertAlmostEqual(first.risk_amount + second.risk_amount, 300.0, places=2)
        self.assertIsNone(third)
        self.assertLessEqual(risk.current_risk, 300.0)

    def test_max_open_positions_is_enforced(self):
        risk = RiskManager(
            account_balance=10_000,
            risk_per_trade=0.01,
            max_open_positions=2,
            max_total_risk=0.10,
        )
        self.assertIsNotNone(risk.calculate_size(signal("BTC/USDT")))
        self.assertIsNotNone(risk.calculate_size(signal("ETH/USDT")))
        self.assertIsNone(risk.calculate_size(signal("SOL/USDT")))

    def test_duplicate_symbol_is_rejected(self):
        risk = RiskManager(account_balance=10_000, max_total_risk=0.10)
        self.assertIsNotNone(risk.calculate_size(signal("BTC/USDT")))
        self.assertIsNone(risk.calculate_size(signal("BTC/USDT")))

    def test_existing_positions_consume_risk_budget(self):
        risk = RiskManager(
            account_balance=10_000,
            risk_per_trade=0.02,
            max_open_positions=5,
            max_total_risk=0.005,
        )
        self.assertTrue(risk.register_open_position(
            "BTC/USDT", "LONG", 100, 96, 108, 10
        ))
        next_position = risk.calculate_size(signal("ETH/USDT"))
        self.assertIsNotNone(next_position)
        self.assertLessEqual(risk.current_risk, 50.0)

    def test_invalid_stop_geometry_fails_closed(self):
        risk = RiskManager(account_balance=10_000)
        self.assertIsNone(risk.calculate_size(
            signal("BTC/USDT", "LONG", entry=100, stop=101, target=105)
        ))
        self.assertIsNone(risk.calculate_size(
            signal("ETH/USDT", "SHORT", entry=100, stop=99, target=95)
        ))

    def test_max_leverage_caps_notional(self):
        risk = RiskManager(
            account_balance=1_000,
            risk_per_trade=0.50,
            max_total_risk=0.50,
            max_leverage=3.0,
        )
        position = risk.calculate_size(signal("BTC/USDT", entry=100, stop=99, target=102))
        self.assertIsNotNone(position)
        self.assertLessEqual(position.notional, 3_000.0)
        self.assertLessEqual(position.risk_amount, 30.0)


if __name__ == "__main__":
    unittest.main()
