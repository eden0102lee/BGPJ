# 會員網站瀏覽器快速驗收

這是獨立、無正式服務憑證的產品流程驗收，使用 `site/dev.mjs` 提供的正式 Worker 程式與全新記憶體 SQLite。每種畫面尺寸獨立建立假屋主、活動及會員資料；兩個隔離的瀏覽器 context 分別扮演屋主與新訪客。測試結束自動關閉瀏覽器、HTTP server 與資料庫，不使用本機既有資料、Chrome/Edge 個人設定檔、LINE 或真實環境變數。

## 本機執行（Node.js 24）

在 `TableDay-Source/TableDay` 目錄下：

```sh
npm install --no-save --package-lock=false --ignore-scripts playwright@1.66.1
npx playwright install chromium --only-shell
node scripts/ui-smoke.mjs
```

Playwright 僅為選用的開發驗收工具，不是網站執行相依套件；平常的 `npm test` 不需下載瀏覽器。若無法下載 Chromium 或已安裝 Edge / Chrome，可明確選擇既有的執行檔，例如 Windows PowerShell：

```powershell
$env:SMOKE_BROWSER='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node scripts/ui-smoke.mjs
```

在 CI 中可另加一個**無秘密、無部署**的測試步驟（同一目錄、Node.js 24）：

```sh
npm install --no-save --package-lock=false --ignore-scripts playwright@1.66.1
npx playwright install --with-deps chromium --only-shell
node scripts/ui-smoke.mjs
```

只有全部通過才以 exit code 0 結束。工具或瀏覽器安裝失敗、UI 斷言錯誤、未預期的跨站請求或未捕捉的 JS 例外都應視為未通過，不應自動略過。

## 實際檢查

- 1440×900 桌機、390×844 行動裝置 viewport 各一次完整流程（後者為 Chromium 模擬，不是 iPhone Safari）。
- 首頁初次啟用屋主帳號，建立每人 $100 的活動，透過分享按鈕取得邀請連結。
- 全新會員從該連結實際註冊、進入活動詳情、點「增加一人」並確認報名，檢查 UI 金額 $200。
- 會員切換「我的帳單」後僅有一筆本人的 $200 待付款帳單；公開「收費管理」頁面顯示該活動的應收金額及上月盈餘，會員沒有新增支出的按鈕。
- 在登入、首頁、帳單、收支頁確認整頁沒有水平溢出。
- 使用 browser route 禁止離開本機測試 origin，並阻擋 Worker 對外 fetch。不得加入真實帳號、付款憑證或服務設定。

本驗收不代替 `npm test`、`npm run validate`、外送和核銷安全性測試或真實 LINE Login/實機驗收。可作為發布前獨立的產品流程 gate。
