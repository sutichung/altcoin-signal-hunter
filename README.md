# 山寨幣訊號獵手 (Altcoin Signal Hunter)

> 自動偵測山寨幣交易訊號 · 多源資料 · 做多/做空完整建議 · 勝率追蹤 · **自主困難學習** · ML · 紙上交易 · **每日自動更新** · Telegram/Discord · Streamlit

**僅供學習研究，非投資建議。加密貨幣風險極高。**

Repo: https://github.com/sutichung/altcoin-signal-hunter

---

## 功能總覽

| 模組 | 說明 |
|------|------|
| 多源行情 | Binance / Bybit / OKX，失敗自動備援 + 重試 |
| 訊號引擎 | 多因子共振、資金費率過濾、**困難學習權重** |
| 交易建議 | 方向、進場、SL、TP、R:R、信心、理由 |
| 風險管理 | ATR 部位、單筆風險%、最大持倉、總風險預算、名義槓桿上限 |
| 績效追蹤 | 勝率、期望值、累計損益 |
| 自主困難學習 | 虧損樣本降權、有效因子強化、建議淘汰 |
| ML Ensemble | LR + RF + GB 投票 |
| 紙上交易 | 模擬開平倉並回寫學習 |
| **每日更新** | GitHub Actions 每天兩次掃描並寫入報告 |
| 推播 | Telegram / Discord |
| Dashboard | `streamlit run dashboard/app.py` |

---

## 每日自動更新（已內建）

GitHub Actions 工作流：`.github/workflows/daily_update.yml`

- **每天兩次**（UTC 00:30、12:30 ≈ 台灣 08:30、20:30）
- 也可在 Actions 頁面按 **Run workflow** 手動跑
- 產出：
  - `data/daily/YYYY-MM-DD.json` 完整報告
  - `data/daily/YYYY-MM-DD.md` 可讀報告
  - `data/latest_daily.json` / `data/LATEST_REPORT.md` 最新摘要

本機手動跑一次：

```bash
python -m src.jobs.daily_update
```

> 第一次若 Actions 無法 push，到 repo **Settings → Actions → General** 確認 Workflow permissions 允許讀寫。

---

## 快速開始

```bash
git clone https://github.com/sutichung/altcoin-signal-hunter.git
cd altcoin-signal-hunter
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
cp config/settings.example.yaml config/settings.yaml

python -m src.main --mode scan --timeframe 4h
python -m src.main --mode scan-paper
python -m src.main --mode stats
python -m src.main --mode learn
python -m src.jobs.daily_update
streamlit run dashboard/app.py
```

公開行情掃描**不需要** API Key。推播才需要填 token。

---

## 設計原則

1. 多因子共振，不單押一個指標  
2. 資金費率過濾擁擠方向  
3. ATR 動態止損止盈  
4. 最低 R:R 門檻  
5. 單筆及全部持倉總風險上限  
6. 困難學習閉環  
7. 紙上交易優先於實盤  
8. **每日歸檔可回測、可追蹤**  

---

## 免責

教育用途。作者不負責任何盈虧。過去績效不代表未來。

## License

MIT
