# 山寨幣訊號獵手 (Altcoin Signal Hunter)

> 自動偵測山寨幣交易訊號、整合多源市場資料、輸出做多/做空推薦，並完整追蹤勝率與績效的開源系統。

**本專案僅供學習與研究使用，不構成任何投資建議。加密貨幣交易風險極高，請自行承擔風險。**

## 核心功能

### 1. 多源資料整合
- **價格與技術指標**：Binance / Bybit / OKX 現貨與合約
- **資金費率 (Funding Rate)**：判斷多空擁擠度
- **未平倉合約 (Open Interest)**：追蹤槓桿資金流向
- **成交量與資金流向**：偵測異常放量
- **市場情緒**：Fear & Greed Index、社交情緒（可擴充）
- **鏈上資料**（可擴充）：交易所流入流出、巨鯨活動

### 2. 自動訊號偵測
系統會同時評估多個因子，並給出**綜合評分**：

| 類別 | 訊號範例 |
|------|----------|
| 趨勢 | EMA 排列、Supertrend、Ichimoku、ADX |
| 動量 | RSI 背離、MACD 交叉、Momentum |
| 波動 | Bollinger / Keltner Channel 突破 |
| 資金面 | Funding Rate 極端值 + OI 變化 |
| 量價 | 放量突破 / 量價背離 |

### 3. 完整交易建議輸出
每個訊號包含：
- **方向**：Long / Short
- **進場價**（建議區間）
- **止盈 (TP)** 與 **止損 (SL)**
- **風險報酬比 (R:R)**
- **信心分數**（0–100）
- **觸發理由**（哪些因子同時成立）

### 4. 績效追蹤
- 自動記錄每一筆訊號的進場、出場、盈虧
- 即時計算勝率、平均獲利、最大回撤、Sharpe 等指標
- 支援回測與紙上交易模式

## 專案結構

```
altcoin-signal-hunter/
├── README.md
├── requirements.txt
├── config/
│   └── settings.example.yaml
├── src/
│   ├── __init__.py
│   ├── data/
│   │   ├── collectors.py      # 交易所與外部資料收集
│   │   └── indicators.py      # 技術指標計算
│   ├── signals/
│   │   ├── engine.py          # 訊號評分引擎
│   │   └── rules.py           # 個別訊號規則
│   ├── risk/
│   │   └── manager.py         # 部位與風險管理
│   ├── tracker/
│   │   └── performance.py     # 勝率與績效追蹤
│   └── main.py                # 主程式入口
├── backtest/
│   └── runner.py
└── tests/
```

## 快速開始

### 1. 安裝

```bash
git clone https://github.com/sutichung/altcoin-signal-hunter.git
cd altcoin-signal-hunter
python -m venv venv
source venv/bin/activate  # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### 2. 設定

```bash
cp config/settings.example.yaml config/settings.yaml
# 編輯 settings.yaml，填入 API Key（建議使用唯讀權限）
```

### 3. 執行即時掃描

```bash
python -m src.main --mode scan --timeframe 4h
```

### 4. 回測

```bash
python -m backtest.runner --symbol SOL/USDT --start 2024-01-01 --end 2025-12-31
```

## 設計原則（提高勝率的關鍵）

1. **多因子共振**：單一指標容易假訊號，要求趨勢 + 動量 + 資金面同時確認才出訊號。
2. **資金費率過濾**：避免在多頭極度擁擠時追多、空頭極度擁擠時追空。
3. **波動率調整部位**：用 ATR 決定止損距離與部位大小，避免高波動幣種一次打爆。
4. **強制風險管理**：每筆風險上限 1–2% 帳戶，預設 R:R ≥ 1.5。
5. **持續追蹤與淘汰**：定期回測，淘汰失效的規則，保留有效的因子。

## 未來可擴充方向

- [ ] 機器學習特徵工程 + 簡單 Ensemble 模型
- [ ] 即時 Telegram / Discord 推播
- [ ] 多交易所套利與資金費率套利訊號
- [ ] 鏈上巨鯨與 Smart Money 追蹤
- [ ] 網頁 Dashboard（Streamlit / Gradio）
- [ ] 紙上交易與實盤下單介面（嚴格分離）

## 免責聲明

本軟體僅供教育與研究目的。作者不對任何使用本系統產生的盈虧負責。加密貨幣市場波動劇烈，過去績效不代表未來結果。請務必自行研究並只使用可承受損失的資金。

## License

MIT
