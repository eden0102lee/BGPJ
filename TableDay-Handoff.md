# 揪一桌｜信義桌遊小屋　專案交接

2026-12-29（台北） · BGPJ / TableDay · 本機原始碼 v3.1.0  
適用對象為接手產品、前後端、測試及部署的 Agent。以下「已實作」表示在這份程式碼中可找到，線上狀態另列。規劃依據為屋主先前提出的需求，技術現況以本機程式與本次測試為準。這份文件是快照，後續請先比對版本。

## 1. 接手時先做什麼

1. 以儲存庫根目錄為起點。先讀本文件和 TableDay-Source/TableDay/README.md，再核對該目錄的 package.json、core.js 和測試。README 部分段落仍標 v2.2.0，姓名配對與 LINE 綁定請對照程式。
2. 進入 TableDay-Source/TableDay 後執行第 7 節的基準測試。先用示範資料，勿把正式帳本、邀請連結或憑證送給其他工具。
3. 原始碼及單機 HTML 由 Git 管理。docs/index.html 為獨立的 Pages 試用版。變更前先確認發布目標。

## 2. 產品目標與完成度

家庭式桌遊空間以手機網頁和 LINE 私訊協助揪團。讓玩家自行報名、查看應付金額、付款後回報，屋主核對收款。每月公開入場費用途，外送為屋主代收的獨立款項。介面與溝通使用繁體中文、台幣、台北時間。

| 工作 | 目前狀態 | 後續重點 |
| --- | --- | --- |
| 活動、場地、會員、候補 | 已實作 | 保持網頁與私訊席次一致 |
| 訂單匯入、姓名記憶、連結會員 | 已實作 | 保留確認與更正，不因同名誤掛帳 |
| 個人帳單、申請核銷、屋主審核 | 已實作，可逐筆或多筆處理 | 尚未接金流或自動查帳 |
| 月收支、上月盈餘與預算 | 已實作 | 外送獨立，跨年與補登須回歸 |
| LINE 登入、既有會員綁定、私訊 | 程式與模擬測試具備 | 尚未證實正式 HTTPS、真實授權與私訊成功 |
| 網頁未繳提醒、多筆核銷 | 已實作（v2.3.0），屋主手動觸發 | 只提醒未繳者，未連結會員另列 |
| 跨場與外送合併的 LINE 私訊通知 | 尚未實作 | 推送額度待定，沿用網頁的待付計算 |
| 許願樹、附議、核准支出 | 已實作（v2.4.0） | 核准即寫入 expenses，飾品與禮物都由 wishes 產生 |
| 會員帳號、D1 資料庫、後台 | 已實作（v3.0.0），本機測試通過 | 尚未部署到 Cloudflare，真實 D1 與 LINE 登入待驗收，見 site/README.md |
| 固定收款入口 | 早期需求，尚待設計 | 付款方式未定 |
| GitHub 試用版與共用服務 | 有靜態檔及伺服器程式 | 本次無法確認公開網址、發布版本或持久化部署 |

## 3. 核心流程與不能破壞的規則

### 會員、權限與邀請

- 一般玩家可提出開團需求、報名、候補、調整自己的資料、建立外送單及申請核銷。新會員預設此級。
- 超級玩家（super）可直接發布、承接待辦需求、管理自己主辦的場次及查閱授權範圍內的收費狀態。不可改費率、代收款核准或管理別人的活動。
- 大師玩家（owner，屋主）唯一。管理所有活動、等級、收費、核銷、支出及預算。屋主身分由管理驗證決定。舊 manager 升為 super，原窄權限人員回一般玩家。權限在伺服器重新判斷。
- 重新產生邀請會使舊邀請失效。未啟用 LINE Login 時，瀏覽器和私訊身分分開，請勿根據暱稱合併。既有 web 會員須在原瀏覽器、同網域用有效邀請登入，核對名稱和會員編號後執行 bindLine。保留會員及席位 ID，更新報名和候補身分。兩個既存會員不自動合併。

### 揪團與席次

- 固定場地「信義桌遊小屋」。可跨日（end 早於 start 表示隔日結束，一律用 core.js 的 ends、during、span 判斷，v3.1.0），時間以 10 分鐘為單位，全屋同時一場。提出需求不占場地，承接或發布時重查重疊。申請人可撤回待承接需求，屋主可退回。
- 網頁只顯示「參加人數」，可輸入或按加減，預設 1 含本人。內部 extra 與私訊 +N 是額外同行人數。例「參加 105 +2」占 3 席，預設每人 100 元，整筆 300 元由報名者負責。
- 可改到離時間與備註。候補可調序、移除、人工核准，須檢查截止、結束與整組容量。取消釋放整組席次。待核銷或已收款時限制自行變更與取消，先撤回申請或由屋主處理實際退款。

### 外送與姓名對應

- 網頁或 LINE 私訊可匯入 Uber Eats 繁中文字型團訂 PDF，上限 5 MB。掃描圖片、不同版面或合計不符要核對並可改手動輸入。PDF 解析和訂單落帳分開。餐點按人歸屬，外送、服務及折抵按人均分或餐費比例分攤，最大餘數法補尾差。同日同名顯示可能合併，先區分同名者。
- 網頁批次連結優先帶入操作者記住的別名，其次為唯一同名候選，多人同名須人工選。比對採 NFKC、移除空白、轉小寫。核對會員編號後確認，支援記住、更正、忘記。每位操作者的記憶獨立，忘記配對不代表取消既有帳單連結。
- 訂單建立者或屋主可管理對應。不可用姓名直接當會員 ID。待核銷、已收款須保護分攤與連結。建立訂單不授予核准付款權。

### 帳單與收支

- bills(s,m) 彙整本人有效入場費及已連結的外送明細。入場費以 seat.id 對應，外送以 link.id（舊資料可回退 order.id）對應。取消、免費或零費率活動不計入。未連結的外送不能猜測付款人。
- claim 每次使用一個 ref，付款方式可記錄現金、轉帳、LINE Pay 或其他。不可重複送審、代他人申請或沿用已變更金額。pending 可由本人撤回 withdrawn，或由有權限者核准 approved、註明原因退回 rejected。不可自審。付款方式只是紀錄，仍需核實款項。
- 入場實收依活動月份歸屬，支出依支出日。上月盈餘＝上月實收－上月支出。本月預算基數＝上月實收入場費總額。補登上月會重算，本月收支不改基數。無上月實收則零。場地／桌遊／雜項預設 50／30／20%，逐月可改，合計 100%。整百基數以百元分配，其他以元分配，補足尾差。
- 例：上月收 3,000、支 800，盈餘 2,200。本月預算仍為 3,000，分別 1,500、900、600。本月收 500、支 100，當月結餘 400。預算不扣款，外送不進場地收入。公開用途與品項，個人帳單依權限顯示。

## 4. 程式入口與資料模型

全案為原生 JavaScript、Node ESM，無需 npm install。以下路徑相對於 TableDay-Source/TableDay/。

| 路徑 | 變更時先看 |
| --- | --- |
| core.js | tableDay() 提供 fresh、upgrade、demo、apply、view、bills、monthReport 等。規則與角色判斷集中在此，命令走 apply，回傳依權限裁切的 view |
| receipt.js、vendor/ | 收據解析及 PDF.js 5.6.205，保留 LICENSE |
| client/app.js | 畫面、事件、身分、LIFF、配對、伺服器請求與本機模式 |
| client/index.html、style.css、art.js | 頁面骨架、樣式、圖形 |
| worker/index.js | fetch、身分驗證、交易、Webhook、LINE 回覆、帳本讀寫 |
| site/ | 正式版網站。worker.js 為登入與後台 API，store.js 與 schema.sql 為資料庫，client/ 為登入頁與後台介面，dev.mjs 供本機預覽 |
| worker/line.js | LINE 身分與私訊，Node 版與正式版共用 |
| wrangler.jsonc | Cloudflare 部署設定，database_id 由屋主填入 |
| server.mjs、scripts/file-store.mjs | 啟動時建置、Node HTTP 轉接、單檔持久化 |
| drizzle/0000_club.sql | Worker 的 club 表，單一帳本列，採 revision 比對更新 |
| line-setup.mjs、setup/、scripts/line-*.mjs | 本機設定、連線檢查、模擬演練 |
| scripts/build.mjs、scripts/validate-artifact.mjs | 合併前端與共享規則、產生離線 HTML、伺服器及測試模組，驗證 default.fetch |
| tests/club.test.mjs、tests/line.test.mjs | 業務規則、權限、網頁、HTTP、LINE 測試 |

帳本為單一狀態物件，Node 檔案外層為 revision 和 data。events 含 people、waitlist；members 以 id 連結，user 表示登入來源；orders 含 links；dinerAliases 依操作者保存；reminders 每位會員只留最近一次提醒的時間與帳單 ref；wishes 存許願籤、附議會員 id 與核准後的支出 id；proposals、claims 存申請；expenses、ratios 存支出及每月比例；next、invite、seen、history 用於編號、邀請、去重與歷史。新增欄位需同步 fresh / upgrade、舊備份讀取、view 和測試。勿把完整帳本回傳每位會員。

### HTTP 介面速查

| 方法與路徑 | 用途 |
| --- | --- |
| GET /api/line/config | 回傳 liffId 與 incomplete，僅 Node 完整設定啟用登入 |
| POST /api/club | JSON action，讀取用 type=load，異動後回傳視圖與 result。綁定前可能只回 pendingLink。上限 100,000 bytes |
| POST /api/pdf | 傳 PDF 原始位元組，解析後回傳 order，確認後再送訂單操作 |
| POST /api/line/webhook | 驗證 x-line-signature，略過重複事件，處理一對一私訊、按鈕及檔案，群組靜默 |

club / pdf 要求 x-table-user 為 32 位十六進位瀏覽器識別。依情境帶 x-invite、x-line-id-token 或屋主管理的 x-admin。LINE 身分由後端驗證 ID token，請沿用 client/app.js 請求流程。勿記錄憑證。常見 action 如下，欄位以相同版本呼叫端與處理端為準。

- 活動用 propose、acceptRequest、save、attend、leave、waitlist、leaveWaitlist、waitMove、waitApprove、waitRemove、party、linkSeat、cancelEvent。
- 訂單用 receipt、manual、linkDiners、linkFood、forgetDiner、method、rename、deleteOrder。款項及月報用 claim、claimMany、review、approveClaims、remind、saveWish、voteWish、removeWish、grantWish、pay、foodPaid、expense、deleteExpense、ratios。
- 身分用 profile、role、invite、bindLine。bindLine 在 worker 處理。LINE 指令表見 README，常用「活動」「時段 明天」「我的活動」「帳單」「申請核銷 八碼帳單編號 轉帳 備註」「收支」。

## 5. 執行環境與資料邊界

| 環境 | 入口與資料 | 適用 |
| --- | --- | --- |
| 單機／靜態 | TableDay.html 或 docs/index.html，OFFLINE=true，localStorage 前綴 tableday3: | 試用、示範、匯出與本機還原。換瀏覽器或網域不共享，登入不搬移單機資料 |
| Node | Start-Windows.cmd 或 node server.mjs，預設 http://127.0.0.1:8787 | 切到正式空間使用共用帳本，示範仍為瀏覽器資料。無金鑰本機可有屋主權限，勿直接公開 |
| LINE 單人測試 | Start-LINE.cmd 或 node line-setup.mjs，http://127.0.0.1:8788/setup | 先按本機試跑，預期 3 席、300 元。真實單人模式限制測試者，獨立帳本 |
| 正式版網站 | wrangler.jsonc、dist/site，Cloudflare Workers 與 D1。本機以 npm run site 執行，資料在 .data/site.sqlite | 共用服務的建議方式。每筆紀錄一列，寫入以 ledger.revision 防止覆寫。三個月前已結清的帳目自動封存 |
| Worker（舊） | dist/server/index.js 搭配 DB 與建表 SQL | 另備的部署入口。Node 專用登入與測試模式不能直接視為已支援 |

Node 預設 .data/club.json，可用 TABLEDAY_DB 指向持久磁碟。一份帳本只用一個 Node 行程，README 標示約 1.9 MB。上線前驗證備份還原、重啟保留、容量與存取限制。不要把正式資料放在靜態網站。

## 6. LINE 接續設定

以下為 Node 版設定。正式版網站改用伺服器端 LINE Login，不需 LIFF，設定名稱見 site/README.md。

- 已有官方帳號的規劃，尚無本次可驗證的正式連線結果。網站登入與 Messaging API 私訊分開測試。成本偏好為免費或低成本，尚未確認主機、推送額度及費用，選型前查當期方案。
- Node 對外需 HTTPS PUBLIC_URL、至少 24 字元 ADMIN_KEY 和反向代理。HOST、PORT 依主機設定。一般啟動不自動讀 .env，Node 22／24 可用 node --env-file=.env server.mjs。設定名稱見 .env.example，密鑰只在受控環境填。
- 登入使用同一 Provider 的 LINE Login 網頁頻道、LIFF，開 openid 與 profile，Endpoint 設 HTTPS 首頁。LINE_LOGIN_CHANNEL_ID、LIFF_ID 須成對。新會員由有效邀請加入，已綁定可走 /?member=1。驗收取消授權、重新登入、登出、跨裝置與原帳單保留。
- 私訊需 LINE_CHANNEL_SECRET、LINE_CHANNEL_ACCESS_TOKEN，Webhook 指向 HTTPS 根網址下 /api/line/webhook。LINE_TEST_USER_ID 僅供單人測試，正式環境移除。LINE_ADMIN_USER_ID 可指定私訊屋主，LINE_GROUP_ID 為選用資格檢查。變更既有 Webhook 前先確認目前用途。
- 目前只回覆私訊。尚無主動 Push、排程催款、自動扣款或自動退款。不得把已送核銷當成款項到帳。

## 7. 重現測試與發布差異

建議 Node 22 或 24，package.json 最低列 18.18。進入 TableDay-Source/TableDay 後執行：

~~~sh
node scripts/build.mjs
node --test tests/club.test.mjs tests/line.test.mjs tests/site.test.mjs
node scripts/validate-artifact.mjs
~~~

也可用 npm test（含 pretest 建置）及 npm run validate。2026-12-29 使用 Node 24.24.0 在隔離副本完成 30/30，產物驗證通過。未提供 TEST_RECEIPT，實際 PDF 條件測試未納入。未測真實 LINE、正式資料、公開網址或手機實機。驗證腳本只檢查產物模組入口等，不代表已上線。 v2.3.0 另於 Node 18.20.8 完成 43/43，並以瀏覽器走過示範流程。

- GitHub 儲存庫 https://github.com/eden0102lee/BGPJ 。整合基準為 8327601，沿用遠端的 TableDay-Source/TableDay 目錄、單機 HTML 與排除規則。v2.2.4 包含外送姓名配對記憶與既有會員 LINE 綁定。舊交接 ZIP 為歷史快照，日後以 Git 為準。
- 從最新 main 建立工作分支。修改來源並執行建置、測試與驗證後，連同 TableDay.html 提交。不要手改建置產物。dist、壓縮檔、金鑰、收據與正式帳本不進版控。
- docs/index.html 為 v2.4.0 的試用檔。build 不更新 docs。另行發布時再複製驗證過的離線檔，保留 .nojekyll 並檢查實際頁面。靜態頁面不支援共用帳本與 LINE 登入。

## 8. 建議協作順序與驗收

以下排序為交接建議，未定事項請保留為產品決策。

| 順序 | 工作與主責檔 | 完成條件 |
| --- | --- | --- |
| 1 | 版本與部署，server.mjs、docs、建置流程 | 核對遠端，分清靜態試用與正式入口。用兩台裝置驗證共享與權限，重啟資料仍在 |
| 2 | LINE 實機，worker/index.js、client/app.js | 新會員邀請、原會員綁定、私訊與網頁同帳、錯誤授權、屋主分權均通過 |
| 3（v2.3.0 已完成） | 網頁未繳提醒，core.js、client/app.js | 共用 bills，按會員彙整多場入場與外送，列日期、項目、小計、總計。待審另列，排除已收、已取消與免收；無欠款不提示 |
| 4 | LINE 個人合併通知與核銷入口 | 每人一則明細與按鈕，登入後只讀本人最新帳單。發送前重查、避免重複、記錄結果，失敗不改付款狀態。用虛構帳號測試，不群發 |
| 5 | 收款與核銷體驗 | 確認固定收款方式、付款說明與對帳依據。合併通知可先導向逐筆申請；一次核銷多筆已於 v2.3.0 實作，部分付款仍待設計，並持續留意重送、退回與金額異動處理 |
| 6（許願已於 v2.4.0 完成） | 許願與回饋 | 許願人姓名僅本人與屋主可見，核准後連結支出。場地回饋、零食是否另列分類仍待定 |

提醒案例：同一人兩場 100、200 元及外送 145 元，合計 445 元。200 元已送審後，待繳提醒為 245 元，待審 200 元分開顯示。全部結清後不再通知。其他會員即使取得同一連結也不能看到這些明細。網頁版已納入 tests/club.test.mjs，LINE 通知仍待開發。

屋主已決定提醒由人工觸發、不排程，並可一次核銷多筆。主機以免費為原則，採 Cloudflare Workers 與 D1 免費方案。先做網頁預覽與測試替身可避免誤發。多人協作建議將 core.js 與資料升級交同一負責人整合，前端、LINE、部署分工，先約定 action、回傳欄位及失敗狀態。每次修改補對應測試並記下版本、相容性與回復方式。

## 9. 可直接貼給下一位 Agent

> 請先讀 TableDay-Handoff.md，核對 Git 版本和 TableDay-Source/TableDay/package.json，再讀 README、相關程式與測試。先回報目前版本、這次任務涉及的規則與未驗證假設，並在隔離環境執行基準測試。保持繁體中文、台北時間、既有會員與帳本相容。依我指定的任務修改來源、補測試，列出改動與實測結果。不要把靜態試用當成共用後端，也不要在未授權下發送真實訊息、改正式帳本或覆蓋遠端。
