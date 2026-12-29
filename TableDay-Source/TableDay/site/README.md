# 正式版網站部署說明

會員、活動、帳款共用同一份資料庫，附獨立後台。使用 Cloudflare Workers 與 D1 的免費方案，不需綁定信用卡，也不需自備網域。

| 網址 | 用途 |
| --- | --- |
| `/` | 會員網站，含登入與註冊 |
| `/admin` | 後台，僅屋主可用。總覽、會員、活動、帳款、操作紀錄、系統 |

## 第一次部署

需要一個 [Cloudflare](https://dash.cloudflare.com/sign-up) 帳號，以及已推送到 GitHub 的這份程式碼。

1. **建立資料庫**：Cloudflare 後台進入 D1，建立名為 `tableday` 的資料庫，複製 Database ID。
2. **填入設定**：把 `wrangler.jsonc` 的 `database_id` 換成剛才的 ID，提交並推送。目前已填入 2026-12-29 建立的正式資料庫，沿用同一個帳號時可略過前兩步。這個 ID 不是機密。資料表會在網站第一次開啟時自動建立。
3. **連結 GitHub**：進入 Workers & Pages，選擇匯入儲存庫 `BGPJ`，依下表設定後部署。

   | 欄位 | 值 |
   | --- | --- |
   | Worker 名稱 | `tableday` |
   | 正式分支 | `main` |
   | 根目錄 | `TableDay-Source/TableDay` |
   | Build command | `node scripts/build.mjs` |
   | Deploy command | `npx wrangler deploy` |

   請關閉非正式分支的自動建置，避免測試中的程式碼連到正式資料庫。
4. **設定管理金鑰**：在 Worker 的 Settings → Variables and Secrets 新增 `ADMIN_KEY`，類型選 **Secret**，長度至少 24 碼。可用下列指令產生：

   ```powershell
   node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
   ```

   金鑰用於建立屋主帳號和忘記密碼時重設，請存放在密碼管理工具，不要貼到聊天或提交到 Git。
5. **建立屋主帳號**：開啟 `https://tableday.xinyi-boardgame.workers.dev`，輸入管理金鑰，設定屋主帳號與密碼。

之後推送到 `main` 就會自動更新網站。所有設定值都請選 Secret 類型，一般文字變數會在下次部署時被清除。

## 邀請會員

- **新朋友**：後台「會員 → 邀請連結」複製連結傳給對方，對方自行設定名稱、帳號與密碼。連結外流時按「更換連結」即可失效。
- **沒有帳號的既有會員**：後台「會員 → 管理 → 產生啟用連結」，對方設定帳號密碼後沿用原有報名與帳單。
- **忘記密碼**：同一位置產生一次性登入連結。系統不寄送 email。
- **屋主忘記密碼**：登入頁選「屋主忘記密碼」，輸入 `ADMIN_KEY` 重設。

等級分為一般玩家與超級玩家，在會員列表直接調整。停用會員會立即登出其所有裝置，報名與帳目保留。

## 匯入舊資料

後台「系統 → 從檔案還原」可匯入本站備份，或舊版 Node 伺服器的 `.data/club.json`。還原會取代目前的活動與帳目，請先下載備份。匯入後，會員要用啟用連結設定帳號。

資料累積多年時，單次匯入可能超過免費方案的運算時間上限。若失敗，資料庫維持原狀。

## 連接 LINE（選用）

登入與私訊助手各自獨立，可以只設定其中一項。兩個頻道必須建立在**同一個 Provider**，否則同一個人會被視為兩位會員。

| Secret 名稱 | 來源 | 功能 |
| --- | --- | --- |
| `LINE_LOGIN_CHANNEL_ID`、`LINE_LOGIN_CHANNEL_SECRET` | LINE Login 頻道 | 使用 LINE 登入與連結帳號 |
| `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN` | Messaging API 頻道 | 私訊報名、查帳與申請核銷 |
| `LINE_ADMIN_USER_ID` | 屋主本人的 Your user ID | 選用，讓屋主在私訊中審核 |

1. LINE Login 頻道的 Callback URL 填 `https://你的網址/api/auth/line/callback`，並將頻道發布，否則只有開發者能登入。
2. Messaging API 的 Webhook URL 填 `https://你的網址/api/line/webhook`。**已有其他接收端時，先記下原設定再更換。**
3. 後台「系統 → LINE」會顯示這兩個網址與目前狀態。

### 主動未繳提醒（選用）

即使已設定 Messaging API，主動推播預設關閉。正式站必須同時設定 LINE Login 與 Messaging API（上表的四個必要 Secret），並完成同一 Provider 的真實 LINE 登入、私訊／核銷入口測試及確認推播額度、收件會員後，再在 Worker 的機密變數設定 `LINE_PUSH_ENABLED=true`。可隨時移除或設定為 `false` 停止主動提醒，網頁提醒與私訊回覆不受影響。

- 屋主在後台「帳款 → 未繳款項」選擇單一或全部已綁 LINE 的會員，確認後才會發送；不會排程自動推播。所有明細在伺服器重新計算，排除已付、待核銷、未綁定或停用之會員。每名收件者合併入場與外送費，提供應繳總額、登入「我的帳單」的核銷連結。訊息達 LINE 長度上限時保留總額並提示到網站看其餘完整明細。
- 同一會員及同一 LINE 收件人每 24 小時各最多一次，解除或重新綁定不會重置限制；已被 LINE 接受不等於一定送達。網路錯誤、5xx 或 429 後，請至少等 1 分鐘、確認額度，再由屋主手動重試。依 [LINE 官方重試規則](https://developers.line.biz/en/docs/messaging-api/retrying-api-request/) 保留原 retry key；帳單內容變動時不重送舊明細，請用網頁提醒。其他 4xx 先修正 LINE 設定，避免重複送出。
- 推播去重表由程式自動增建；只保存會員、收件者及內容摘要、重試識別碼、時間及狀態，不包含完整帳單或 LINE 憑證。帳本還原不清除該表。真實訊息可能消耗月度推播額度，請先用測試帳號驗收。本機測試以 mock LINE API 執行，沒有發送真實訊息。

正式版不使用 LIFF。收據 PDF 請在會員網站的「外送分帳」匯入；私訊的說明及附件回覆皆會附本站外送分帳入口，提醒會員登入後匯入，不下載 LINE 附件。舊版自架 Node／LIFF 私訊仍支援直接匯入 5 MB 以內的繁中電子明細 PDF。

## 備份與帳目封存

- **每月自動備份**：每天台北時間 03:17 檢查，當月還沒有備份就建立一份，失敗會在隔天重試。備份存在 Cloudflare KV 的 `tableday-backups`，與資料庫分開，保留約 13 個月。後台「系統」可查看與下載，「操作紀錄」會留下紀錄。
- **還原**：下載需要的月份，再用「從檔案還原」匯入。備份含會員姓名與帳目，不含密碼，請妥善保存。
- 自動備份與網站在同一個 Cloudflare 帳號。為防帳號遺失，建議每季下載一份存到自己的電腦或雲端硬碟。
- D1 免費方案另可把資料庫回復到 7 天內的任一時間點。
- 三個月前且已結清的活動與外送會自動封存，讓網站維持在免費方案的運算額度內。未繳款項不會封存，月報數字不變。需要更正時，可在後台「系統」重新開啟該月份 7 天。

## 本機預覽

需要 Node.js 24 以上，不需 `npm install`。

```powershell
npm run site
```

開啟 `http://localhost:8790/`。資料存於 `.data/site.sqlite`，與正式網站無關。第一次使用的管理金鑰在 `.data/site-admin-key.txt`。

## 程式位置

| 檔案 | 內容 |
| --- | --- |
| `site/worker.js` | 登入、工作階段、會員 API、後台 API |
| `site/store.js`、`site/schema.sql` | 資料庫讀寫、衝突處理、資料表 |
| `site/client/` | 登入頁與後台介面。會員網站沿用 `client/app.js` |
| `worker/line.js` | LINE 私訊，與 Node 版共用 |
| `core.js` | 活動、帳款與權限規則，所有版本共用 |
| `tests/site.test.mjs` | 正式版測試，需要 Node.js 24 |
