# cheng 數據獵手會員版（安全登入）設定

架構：GitHub Pages 前端 + Supabase Auth 免費後端。
- 密碼只送到 Supabase，由 Supabase 伺服器端雜湊保存；前端不存密碼、不存帳號資料庫。
- Session token 只放瀏覽器 sessionStorage（關分頁即清），登入狀態向 Supabase 驗證。
- 會員等級（free / premium / admin）存在 Supabase `profiles` 表，RLS 鎖定：只能讀自己的、不能自己改 role。
- 未設定 Supabase 前，登入頁 fail-closed：不開放註冊登入、不做假帳號。

## 你本人要做的步驟（一次，約 5 分鐘，零預算）

1. 開 https://supabase.com 登入（可用 GitHub 登入）。
2. 若舊專案顯示 Paused，按 **Restore project**（免費還原，不要升級 Pro）；沒有專案就 **New project**，選 Free 方案，地區選 Singapore 或 Tokyo，設一組資料庫密碼並自己保存（不要貼到聊天）。
3. 專案建好後，左側 **SQL Editor** → New query → 貼上 `supabase-setup.sql` 整份 → **Run**。
4. 左側 **Authentication → Sign In / Providers**：確認 **Email** 已啟用；建議開啟 **Confirm email**（註冊要收驗證信）。
5. 左側 **Authentication → URL Configuration**：Site URL 填 `https://sutichung.github.io/altcoin-signal-hunter/member/`，Redirect URLs 也加同一行。
6. 左側 **Project Settings → API**：複製 **Project URL** 和 **anon public**（或 publishable）key。這兩個是公開值，可以貼給 Muse 填進 `config.js`；**service_role key 絕對不要貼、不要放前端**。
7. Muse 把 URL + anon key 填入 `docs/member/config.js` 並推上 GitHub 後，你開會員連結，用你的 email 註冊第一個帳號。
8. 回 Supabase SQL Editor 執行（email 換你的）：`update public.profiles set role='admin' where email='你的email';`

完成後連結：https://sutichung.github.io/altcoin-signal-hunter/member/

## 安全邊界（誠實說明）

- 數據獵手的訊號是瀏覽器用公開交易所 API 即時算的，程式碼在 GitHub Pages 上人人可見；登入牆擋的是「會員介面與會員資料」，不是把公開行情變成秘密。真正要保護的會員資料（等級、未來結算紀錄）放 Supabase 並靠 RLS 保護。
- 免費 Supabase 專案閒置約 7 天會自動暫停，屆時登入會失敗，需到 Dashboard 按 Restore（免費）。
