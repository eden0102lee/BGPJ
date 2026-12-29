# 揪一桌正式版 LINE 會員與私訊串接驗收手冊

適用版本：TableDay v3.1.0，公開整合測試基準 `edc36a7`（PR #20）及後續包含本手冊的候選版。這是**設定與測試計畫，不是正式發布或真實連線完成的證明**。

本手冊分三關：先在本機完全模擬；之後由屋主另行同意，才使用隔離的真實測試頻道／帳本驗收；最後另做正式發布決定。這階段不接金流、不自動查帳、不代替屋主核對收款，也不申請付費方案。

## 1. 選對測試環境

| 入口 | 能驗證什麼 | 注意 |
| --- | --- | --- |
| `dist/tableday.html` 或 GitHub Pages | 單機示範、瀏覽器資料 | 不會同步、不能證明正式 LINE 登入或私訊成功 |
| `Start-LINE.cmd`／`node line-setup.mjs` | 舊自架 Node 的單人 LINE 工具及本機模擬 | 屬於舊 Node／LIFF，不是正式 Workers 的設定流程 |
| `npm run site` | 正式網站樣式與 API 的本機 SQLite 預覽 | 本機網址並非 LINE 可回呼的正式 HTTPS 網址 |
| 正式版的隔離測試 Worker／D1 | 未來實際 LINE Login、Messaging API、跨裝置與資料同步 | 必須獨立於正式 Worker、D1、KV 與正式會員，待授權方可設定 |

**正式網站不用 LIFF。** 它採伺服器端 LINE Login v2.1；私訊另用 Messaging API。正式站忽略舊 Node 的 `LINE_TEST_USER_ID`，不可把填這個欄位當作正式站的單人保護。因此做真實測試時，使用只有指定測試者的獨立 LINE 官方帳號與隔離資料庫，不直接使用正式帳本。

## 2. 第一關：現在即可執行的本機模擬

使用 Node.js 24，從 BGPJ 儲存庫根目錄：

```sh
cd TableDay-Source/TableDay
node -v
node scripts/build.mjs
node --test tests/formal-line-flow.test.mjs
npm test
npm run validate
```

不需要 LINE 帳密、秘密變數、真實收據、連線、安裝第三方 npm 套件，也不需要開啟正式網站。測試使用記憶體 SQLite、兩個不同的虛構 LINE 識別碼及模擬 LINE API；意外使用一般網路請求會直接失敗。

預期兩項專項測試通過：

1. 舊網頁會員帶著已有報名、帳單連結 LINE；新會員透過邀請及 LINE 登入加入。兩位會員經 LINE 私訊操作同一份測試帳本；由屋主手動審核，最後僅向尚有待付款項的會員產生一份虛構 LINE 提醒。提交／核銷的狀態和帳單合計在網頁與私訊一致。
2. 另一份獨立帳本中，新朋友先透過私訊邀請加入，之後在沒有邀請連結的新裝置使用 LINE 登入，保留同一會員 ID 與已存在的帳單，不新增第二個會員。

本次候選使用 Node.js 24.24.0：專項 2/2、完整測試 131/131（0 失敗、0 跳過），產物驗證通過。後續變更以重新執行結果為準。

已有的 `tests/site.test.mjs`、`tests/line-recovery.test.mjs`、`tests/activity-waitlist.test.mjs` 等會另外覆蓋授權取消／錯誤、跨帳號權限、候補、並行、重送、隱私與防重複推播。不要將 mock 成功視同 LINE 平台或正式 D1 實機已驗收。

## 3. 第二關：屋主另行同意後的隔離真實測試設定

以下只是核對清單，本次未進行任何真實設定、登入、Webhook 更換、推播或部署。若已有使用中的官方帳號、LINE Provider 或 Webhook，**不得直接覆蓋、移動或清除原設定**。

### A. 測試環境與 LINE Provider

- [ ] 選擇與正式服務區隔的測試 Worker、D1、備份 KV、測試網址與測試資料；不得沿用儲存庫內正式資料庫的綁定 ID。關閉非正式分支的自動正式發布，確認部署目標不是 `main` 的正式站。
- [ ] 準備只有屋主及指定測試者使用的測試 LINE 官方帳號；LINE Login 頻道與它的 Messaging API 頻道必須隸屬**同一個 Provider**。不同 Provider 的使用者 ID 不同，即使顯示名稱相同也不能視為同一會員。
- [ ] 確認測試頻道的角色與測試者授權。未發布的 Login 頻道應先使用具有測試權限的帳號；待實機驗收並獲屋主同意後，才考慮開放一般使用者。不要為測試開放真實朋友或傳送群組邀請。
- [ ] 在測試網站使用獨立 `ADMIN_KEY` 設立屋主帳號，建立純假資料，不上傳真實帳本、收據或匯入正式會員。

官方參考：[LINE Login 開始設定](https://developers.line.biz/en/docs/line-login/getting-started/)、[同一 Provider 的使用者 ID](https://developers.line.biz/en/docs/messaging-api/getting-user-ids/)、[啟用 Messaging API](https://developers.line.biz/en/docs/messaging-api/getting-started/)。

### B. 正式版 LINE Login（網站登入）

1. 在 [LINE Developers Console](https://developers.line.biz/console/) 核對同一測試 Provider 的 LINE Login 頻道，App type 使用 Web app。
2. Callback URL 設為隔離測試網站的完整 HTTPS 路徑：

   ```text
   https://你的隔離測試網址/api/auth/line/callback
   ```

   不是 GitHub Pages、不是 LIFF endpoint、不是 Messaging API Webhook，也不是本機 HTTP 網址。此程式的 LINE Login 要求 `profile` 與 `openid`，不需 email 權限。
3. 在隔離 Worker 機密設定填入 Login 頻道的 Channel ID 與 Channel secret（見下表）。開啟會員網站登入頁，應有「使用 LINE 登入」；開啟有效邀請頁應有「使用 LINE 加入」。用一位已授權測試者驗證授權成功與取消授權後的返回／重新登入。
4. 如需讓登入畫面提供加入官方帳號好友選項，先核對測試 LINE Login 頻道與正確測試官方帳號的連結。即使沒有顯示加好友提示，私訊試跑前仍須讓測試者自行加正確的測試官方帳號為好友。

官方參考：[LINE Login Web app OAuth 流程與 Callback](https://developers.line.biz/en/docs/line-login/web/integrate-line-login/)。

### C. Messaging API（官方帳號私訊）

1. 在 [LINE Official Account Manager](https://manager.line.biz/) 確認測試官方帳號已啟用 Messaging API，核對其 Provider 與 Login 頻道相同；在 Developers Console 取得 Messaging API 頻道的 Channel secret 與 Channel access token。
2. 在隔離 Worker 機密設定填入 Messaging API 的兩個值後，核對 `/admin → 系統 → LINE` 顯示的 Webhook URL：

   ```text
   https://你的隔離測試網址/api/line/webhook
   ```

3. 僅對核准的測試頻道，在 Messaging API 頁面設定 Webhook URL，按 Verify；成功僅表示接收端能回應，不能證明會員、指令或私訊已正常。開啟 Use webhook，並核對 Webhook redelivery 已啟用（不保證每則失敗回覆都可重送）。維持群組聊天關閉，核對歡迎訊息與自動回覆，避免兩份相同回覆；純私訊不需將官方帳號拉進群組。
4. 使用指定測試者加入**測試**官方帳號好友，待屋主另行核准真實測試後，再從私訊傳送 `活動`。對未加入會員應提示邀請，而非顯示私人資料；加入會員後，才會提供可用活動與個人帳單。

官方參考：[建立 Bot／Webhook 設定](https://developers.line.biz/en/docs/messaging-api/building-bot/)、[Verify Webhook](https://developers.line.biz/en/docs/messaging-api/verify-webhook-url/)、[Webhook redelivery](https://developers.line.biz/en/docs/messaging-api/receiving-messages/#redeliver-a-webhook-that-failed-to-be-received)。

### D. 機密設定清單

在隔離 Worker 的 Settings → Variables and Secrets 設定。依 [site/README.md](README.md) 使用 Secret 類型，避免部署時一般變數被覆蓋。**只核對欄位是否存在，不抄錄內容到 Git、文件、截圖、聊天、前端或測試紀錄。**

| Key | 來源／用途 |
| --- | --- |
| `ADMIN_KEY` | 屋主自行產生，至少 24 碼；隔離站屋主創建與重設 |
| `LINE_LOGIN_CHANNEL_ID` | LINE Login 頻道的 Channel ID |
| `LINE_LOGIN_CHANNEL_SECRET` | LINE Login 頻道的 Channel secret，供 OAuth callback 驗證 |
| `LINE_CHANNEL_SECRET` | **Messaging API** 頻道的 Channel secret，供 Webhook 簽章驗證 |
| `LINE_CHANNEL_ACCESS_TOKEN` | Messaging API 頻道的 Channel access token，供讀取個人名稱、回覆及可選推播 |
| `LINE_ADMIN_USER_ID`（選用） | 若需測試屋主私訊審核，填屋主在同一 Provider 的個人 U 開頭 user ID（不是 @ 開頭的官方帳號 ID）。否則留空，使用網站後台人工審核 |
| `LINE_PUSH_ENABLED` | **先保持未設定或 `false`**。真實推播另行確認測試對象、額度及屋主同意後，才在隔離站啟用 `true` |

正式版不需 `LIFF_ID`、`LINE_TEST_USER_ID` 或 `LINE_GROUP_ID`。若只設定登入或私訊之一，該功能可獨立使用，但合併提醒必須兩者都已設定與驗收。

## 4. 會員、報名與核銷驗收腳本

本機專項測試以以下帳本驗證。未來真實測試只在隔離環境重現，可用網站後台觀察同一會員編號、報名席數與帳單明細。以下金額皆為虛構**新臺幣**資料，沒有真的付款。

### 測試資料

- A：已有密碼及原報名的會員。
- B：全新 LINE 會員，未設密碼。
- 另外準備純私訊邀請加入的獨立 C 測試者（可分開跑，不與 A/B 共用 LINE 身分）。
- 屋主建立三場不重疊的未來活動，每場 8 人／每人 NT$100，記下實際活動編號 A1、A2、A3（以下指令用實際編號，不輸入字母 A1）。三場分別命名「第一場測試」、「第二場測試」、「第三場測試」。
- 主動提醒保持關閉，除非進入第 5 節已獲核准的隔離測試。

| 階段 | 操作 | 預期結果（逐項打勾並記錄） |
| --- | --- | --- |
| A 舊會員 | 密碼登入，於第一場報名 2 人；記下顯示會員編號及原帳單。使用「我的空間 → 連結 LINE」，授權 A 原本的 LINE | 保留會員編號、原報名 2 席、原 NT$200 帳單與既有登入方式；LINE 連結後仍為同一會員；不另建立帳號 |
| A 跨裝置 | 另一瀏覽器直接進會員網站使用「使用 LINE 登入」，不重用邀請 | 查到同一會員與 NT$200。同一 LINE 若已屬於另一會員，不得自動合併；請屋主核對，不重複建戶 |
| B 全新會員 | 屋主後台「會員 → 邀請連結」提供給指定測試者 B；B 開啟邀請並按「使用 LINE 加入」 | 建立一位一般玩家，與 A 不同。B 可跨裝置直接 LINE 登入，不重複註冊 |
| C 私訊先加入（替代路徑） | 未加入者傳 `活動` 應提示邀請；屋主從測試後台邀請連結的 `#invite=` 後方取得邀請碼，透過私下方式提供給指定測試者；C 傳 `加入 邀請碼` 後報名；另裝置從網站使用 LINE 登入（無邀請碼） | C 原私訊會員 ID、報名與帳單保留；無須重新註冊或再次邀請。請勿在報告記錄真的邀請碼 |
| B 私訊報名 | `活動`，`時段 明天`（或指定日期），`參加 第一場編號 +2` | 網頁與私訊同樣顯示 B 共 3 人、NT$300；A+B 共 5 席。+2 表示額外同行 2 人；網頁人數含本人 |
| B 到離時間 | `到離 第一場編號 19:10 21:50 測試晚到`，然後 `我的活動` | B 自己及活動管理者網頁顯示到離與備註；其他會員看不到私人備註 |
| 私人帳單 | A、B 分別傳 `帳單` | A 只見自己的 NT$200；B 只見自己的 NT$300，不互相顯示、無其他會員帳單 |
| A 申請、人工核准 | A 傳 `申請核銷 八碼帳單編號 轉帳 假資料`；屋主在 `/admin → 帳款 → 待確認收款` 勾選 A、確認已收款（僅測試） | A 初為待核銷，屋主核准後才已收款；A 私訊 `我的申請` 顯示已核銷 |
| B 調整、人工退回 | B 傳 `同行 第一場編號 +1` 改為 2 人、NT$200；用 `申請核銷 八碼帳單編號 現金 假資料` 送審。屋主退回，填「測試未核對」 | 只調整 B 的報名。B 的 `我的申請` 顯示退回原因；此筆恢復待付、允許正確重送，重送後留在待核銷（NT$200） |
| B 其他待繳 | B 傳 `參加 第二場編號 +0`（100）與 `參加 第三場編號 +1`（200）；屋主建立一筆虛構外送 NT$145 並連結 B | B 待付合計 445，第一場 200 元已待核銷分開顯示；A 已核准的 200 元不列入 B |
| 候補／取消補充驗收 | 另一測試場先報滿，指定測試者 `候補 活動編號 +1`；現有未收費玩家 `取消 活動編號`，管理者人工核准候補整組或玩家 `取消候補 活動編號` | 候補不占席、不產生帳單；整組名額足夠才核准，沒有自動拆組；已收款或待核銷不可直接取消報名 |
| 其他私訊 | `我的申請`、`收支`、`說明`；傳送不含私人資料的合成 PDF（未來才做） | 正式版本不從 LINE 下載或匯入 PDF，回覆網站「外送分帳」入口 `/#page=3`，登入後自行匯入；不因此產生帳單 |

任何日期／金額／會員 ID 不一致、兩位會員的資料混在一起，或屋主以外身分可以核准款項，立即停止隔離驗收、先保留去除敏感資料的狀態與畫面。不得用手動合併帳戶、刪除正式資料或補發 LINE 等方式掩蓋問題。

## 5. 屋主限定的合併未繳提醒驗收（獨立授權）

**本機 mock 已涵蓋以下動作；真實 LINE 推播尚未進行。** 正式上線前應另取得屋主同意及測試者同意，確認隔離官方帳號的當月剩餘推播額度，無須購買額外額度，不開啟付費方案。

- [ ] 首先保持 `LINE_PUSH_ENABLED=false` 或未設定：後台系統應顯示未啟用，帳款頁只有網頁提醒，私訊回覆依舊可用。
- [ ] 確認四個 LINE Secret 皆已設定、兩位測試會員身分已核對、登入與待核銷入口已驗收。只在完成授權且額度確認後，才於隔離站啟用 `LINE_PUSH_ENABLED=true`。
- [ ] B 為一般玩家，無法進入屋主後台或主動推送他人提醒；屋主在 `/admin → 帳款 → 未繳款項` 只點 B 的「LINE 提醒」，核對姓名、明細及合計後才確認。**不要點提醒全部**。
- [ ] B 只收到一份合併提醒：第二場 100、第三場 200、外送 145，合計 NT$445。第一場 200 待核銷不應列入；不應出現 A 的任何帳款或其他會員資料。網頁提醒保留。
- [ ] 點「申請核銷」按鈕／連結，指向測試網站 `/#page=5`。若尚未登入，LINE 登入後返回該頁，查到 B 原會員與即時帳單。
- [ ] B 核對本人實付項目後，用網站一次申請核銷三筆；屋主在測試帳本人工審核全部待核銷。B 私訊帳單待付款與待核銷都應為 0。屋主不再對沒有欠款者發提醒。
- [ ] 防止重複：mock 驗收同會員、同 LINE 收件人 24 小時內各最多一次；實際驗收看管理狀態與 mock 結果即可，**不必為驗收故意重送真實訊息**。API 已接受不等於手機已收到，應讓指定測試者回報實際顯示。
- [ ] 如遇發送失敗，先檢查頻道／配額與系統狀態。網路／5xx/429 類別只在相同會員、收件者及相同內容、原 retry key、冷卻時間條件下由屋主手動重試；資料變動用網頁提醒。LINE Reply API 的失敗不會觸發補償 Push。

訊息計算依 [LINE 官方 Messaging API pricing](https://developers.line.biz/en/docs/messaging-api/pricing/)；Reply 與主動 Push 計數規則不同，實際免費額度、台灣當期方案及剩餘量應以測試官方帳號後台為準。此功能無自動排程、不做金流扣款。

## 6. 常見問題與停止條件

| 現象 | 先查證（不修改正式服務） |
| --- | --- |
| 看不到使用 LINE 登入 | 是否開到正式型 Worker（不是 GitHub Pages／本機單機版）；後台 LINE Login 設定狀態及 Login 兩個 Secret；是否測試頻道可用 |
| LINE 登入回呼失敗或取消 | LINE Login 的 App type、精確 HTTPS Callback URL、測試角色；重新由會員網站進行登入，勿重複註冊 |
| 同一人出現兩會員 | Login 與 Messaging API 的 Provider 是否一致；既有會員應以原帳號登入後「連結 LINE」。停止新增或合併，請屋主核對會員編號 |
| Verify Success 但沒收到私訊 | Verify 只是 Webhook 通訊驗證。檢查 Use webhook、正確測試頻道／Channel secret、Messaging token，測試者是否已加好友、是否已有有效邀請加入 |
| 收到兩份回覆 | 核對測試官方帳號的自動回覆／歡迎訊息；檢查 webhook 重送及原事件狀態，不使用額外主動推播補傳 |
| 沒收到或只收到部分回覆 | 回到網頁「我的活動／我的帳單／我的申請」確認業務結果。LINE redelivery 不保證交付，請勿盲目重複報名或申請；檢查 Event ID、時間與成功／未知／拒絕狀態，不保存完整私人訊息 |
| 不能主動提醒／LINE 拒絕 | 檢查雙頻道配置、功能 flag、帳單是否已繳或待核銷、是否綁定及停用、剩餘推播額度和冷卻時間。保持網頁提醒，勿自動購買或群發 |

完成隔離測試後，保持 LINE 主動提醒停用；若曾取得授權啟用了測試 Webhook 或真實測試旗標，只限該測試環境撤銷，核對沒有影響正式官方帳號。任何正式 Webhook 變更或通知模式啟用都要另行確認。不要將本機、測試 Worker 或測試帳本轉入正式資料。

## 7. 驗收紀錄／發布待辦

| 關卡 | 狀態 | 需保留證據 |
| --- | --- | --- |
| 本機 mock：活動、會員、核銷、提醒、重送、權限 | 可立即執行，候選版以自動測試報告為準 | Git commit、Node 版本、通過／失敗／跳過數 |
| 隔離 LINE Login、私訊、跨裝置、Webhook Verify | 尚需屋主批准及真實驗收 | 測試日期、測試環境、角色、是否保留同一會員 ID（以代號記錄）、步驟成功與失敗，不保存 token／邀請碼 |
| 隔離測試單一 LINE 主動提醒及額度 | 未進行真實推播 | 屋主同意、測試對象代號、額度檢查、是否收到一份正確的提醒 |
| 正式 D1／Worker、改 Webhook、啟用推播、正式發布 | 待獨立發布驗收與屋主批准 | 正式與測試資源邊界、備份與回復計畫、正式版本、切換結果 |

設定與操作完畢後再更新本表，不把既有 CI 或本機模擬寫成「已正式連線」。任何費用方案、金流、對帳自動化均為另案，現在仍是人工核對款項。
