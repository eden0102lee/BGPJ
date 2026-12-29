# 開發 Agent 協作與驗收指引

本文件給同時接手 BGPJ／揪一桌（TableDay）的開發 Agent 使用。目標是從 GitHub 最新 `main` 共同作業：各自使用獨立分支、以 Pull Request 審查、用 Node.js 24 跑既有測試，並守住正式發布邊界。

產品規則、資料模型與業務限制以 [`TableDay-Handoff.md`](TableDay-Handoff.md) 為準。本文件只規範 Git 協作、測試與發布邊界。兩邊衝突時，先停下來回報，不要自行改正式環境。

核對基準（撰寫時的最新 `main`）：

| 項目 | 值 |
| --- | --- |
| 儲存庫 | https://github.com/eden0102lee/BGPJ |
| `main` 提交 | `7475ebd`（`Let events run past midnight and pick times up to 24:00 (v3.1.0)`） |
| 套件版本 | `TableDay-Source/TableDay/package.json` 的 `3.1.0` |
| 預設分支 | `main` |

接手時請重新 `git fetch origin main`，以當時的 `origin/main` 為準。交接文件是快照，版本號、指令與路徑若已變動，以最新原始碼為準並在 PR 註明。

## 1. 接手順序

依下列順序閱讀與核對，再開始改程式：

1. 讀本文件，確認這次任務的範圍、禁止事項與回報格式。
2. 讀 [`TableDay-Handoff.md`](TableDay-Handoff.md)，記下目前版本、這次任務碰到的規則，以及尚未驗證的假設。
3. 讀 [`TableDay-Source/TableDay/README.md`](TableDay-Source/TableDay/README.md)。部分段落仍標舊版號，姓名配對與 LINE 綁定請對照程式。
4. 核對 [`TableDay-Source/TableDay/package.json`](TableDay-Source/TableDay/package.json) 的實際指令與 `engines`。
5. 讀正式站部署說明 [`TableDay-Source/TableDay/site/README.md`](TableDay-Source/TableDay/site/README.md)，分清本機預覽、GitHub Pages 試用與 Cloudflare 正式站。
6. 依任務再讀相關程式與測試。規則集中在 `TableDay-Source/TableDay/core.js`；正式站入口在 `TableDay-Source/TableDay/site/`。
7. 在隔離環境、使用示範或測試替身執行第 4 節的基準測試。先回報版本、規則與未驗證假設，再修改來源。

只查看公開儲存庫的原始碼與文件。正式帳本、會員資料、邀請連結、`.env`、Cloudflare／LINE 憑證、環境 secrets 與私有資源都不在協作範圍內。

## 2. 環境與資料邊界

先確認發布目標，再決定能不能改某個檔案。

| 環境 | 實際位置 | 用途 | Agent 預設做法 |
| --- | --- | --- | --- |
| 單機 HTML | `TableDay-Source/TableDay/TableDay.html` | 可直接用瀏覽器開啟的離線試用檔，資料在該瀏覽器 | 改來源後由建置產生；不要手改這份產物 |
| GitHub Pages 試用 | `docs/index.html`、`docs/.nojekyll` | 靜態試用頁。交接文件記載為 v2.4.0；`npm test` 的建置**不會**更新 `docs/` | 當成單機試用，**不是**共享系統。未獲明確指示時不要複製或發布 |
| Node 本機伺服器 | `TableDay-Source/TableDay/server.mjs`，預設 `http://127.0.0.1:8787` | 本機共用帳本試用。無金鑰時只綁本機 | 僅在任務需要且使用示範資料時啟動。不要公開、不要接正式帳本 |
| 正式站本機預覽 | `npm run site`（`site/dev.mjs`），`http://localhost:8790/` | 正式站程式的本機預覽，資料在 `.data/site.sqlite` | 與正式網站無關。需要 Node.js 24。不要把本機資料當成正式帳本 |
| Cloudflare 正式站 | `wrangler.jsonc`、`site/`；部署說明見 `site/README.md` | 會員、活動、帳款共用的正式服務。正式分支為 `main` | **推送到 `main` 或合併進 `main` 可能觸發正式部署。** Agent 不部署、不改正式資料、不填正式密鑰 |

補充：

- GitHub Pages 只提供靜態檔。它不支援共用帳本、會員登入或 LINE。兩台裝置打開同一 Pages 網址，看到的仍是各自瀏覽器裡的試用資料。
- 正式站本機預覽需要 Node.js 24 以上。`package.json` 的 `engines` 目前寫 `>=18.18.0`，但 `tests/site.test.mjs` 在缺少 Node.js 24 內建 SQLite 時會跳過正式站測試。協作驗收一律使用 **Node.js 24**。
- 全案為原生 JavaScript、Node ESM。建置與測試**不需要** `npm install`。
- `dist/`、壓縮檔、`.env`、`.data/`、SQLite、收據 PDF 與正式帳本不進版控。根目錄 [`.gitignore`](.gitignore) 已排除這些項目。

## 3. 分支命名與提交

每位 Agent、每項任務使用一條獨立分支。從最新 `main` 開出，只在自己的分支提交。

```sh
git fetch origin main
git checkout main
git pull origin main
git checkout -b <前綴>/<任務簡稱>-<短碼>
```

命名規則：

- 使用小寫英數與連字號，避免空白與中文路徑。
- 前綴用來區分執行環境，例如 `cursor/`、`dot/`、`agent/`。
- 任務簡稱描述這次要做的事，例如 `agent-workflow-guide`。
- 短碼避免與其他 Agent 撞名，例如平台給的後綴。
- 一條分支只做一件任務。不要把別人未合併的分支當成基準，除非任務明確要求疊在該 PR 上。

提交與推送：

- 只 `git push` 自己的開發分支。
- 直接推送 `main`、改寫 `main` 歷史、合併自己的 PR，都要等屋主明確授權。
- 修改來源後，若任務包含程式變更，先執行建置與測試，再連同需要版控的 `TableDay.html` 一起提交。`docs/index.html` 只有在任務明確要求發布 Pages 試用檔時才更新。
- 提交說明寫清楚改了什麼、為什麼改。不要提交金鑰、帳本、收據或建置暫存目錄。

## 4. 測試

在 `TableDay-Source/TableDay` 目錄、使用 Node.js 24 執行。先確認版本：

```sh
node -v
cd TableDay-Source/TableDay
```

`package.json` 目前提供、且協作時必須使用的指令：

| 指令 | 實際內容 | 用途 |
| --- | --- | --- |
| `npm test` | `pretest` 先跑 `node scripts/build.mjs`，再跑 `node --test tests/club.test.mjs tests/line.test.mjs tests/site.test.mjs` | 建置後執行業務規則、LINE 模擬與正式站測試 |
| `npm run validate` | `node scripts/validate-artifact.mjs` | 檢查建置產物是合法 ESM，且 Worker 匯出 `default.fetch` |

等價的手動步驟（交接文件第 7 節）：

```sh
node scripts/build.mjs
node --test tests/club.test.mjs tests/line.test.mjs tests/site.test.mjs
node scripts/validate-artifact.mjs
```

其他已存在、但預設不要執行的指令：

| 指令 | 說明 |
| --- | --- |
| `npm run build` | 只建置，不跑測試 |
| `npm run site` | 啟動正式站本機預覽。任務未要求時不要開 |
| `npm start` | 啟動 Node 伺服器 |
| `npm run line-setup`、`npm run line-test` | LINE 本機設定或單人測試。會碰到真實頻道設定時一律停止 |

測試時遵守：

- 使用示範資料、測試替身與模擬簽章。`TEST_RECEIPT` 未提供時，實際收據 PDF 條件測試本來就不納入。
- 回報 Node 版本、通過／失敗／跳過數。正式站測試若因 Node 版本被跳過，這次驗收不算完成。
- `npm run validate` 只代表產物入口可載入，不代表已上線、已接真實 LINE，或正式資料正確。
- 任務若只改文件，仍應核對文件中的路徑與指令確實存在；並在 PR 寫明未跑完整測試的原因。

## 5. 回報 Pull Request

程式或文件完成後，向 `main` 開 Pull Request，讓屋主審查。任務若要求草稿，就開草稿 PR。

PR 至少寫明：

1. **對應任務**：Issue 或需求原文。
2. **基準**：從哪一個 `main` 提交開出。
3. **變更範圍**：改了哪些路徑；沒改哪些（業務程式、部署設定、`docs/`、正式站）。
4. **測試**：Node 版本、`npm test` 與 `npm run validate` 的結果。只改文件時，寫明核對過的路徑與指令。
5. **未驗證項目**：真實 LINE、Cloudflare 正式部署、正式帳本、手機實機、GitHub Pages 公開頁等。
6. **發布影響**：合併後是否可能觸發 `main` 的正式部署；這次有沒有更新 Pages 試用檔。
7. **資料與訊息**：確認未讀正式資料、未複製秘密、未傳送 LINE 訊息。

審查期間：

- 依審查意見在同一條開發分支修正並更新 PR。
- 等待屋主決定是否合併。Agent 不自行合併、不把草稿改成可合併來規避審查，除非任務明確要求。
- 其他 Agent 的未合併 PR 可能改到同一批檔案。整合前先看 `main` 是否已前進，必要時把最新 `main` 併回自己的分支再重跑測試。

## 6. 整合前驗收順序

合併進 `main` 之前，依序完成下列檢查。前一步未通過就不要進入下一步。

1. **範圍**：diff 只包含這次任務允許的檔案。沒有憑證、帳本、收據、`.data/`、`.env`。
2. **基準**：分支仍基於最新或已重跑過測試的 `main`。與其他進行中 PR 的衝突已處理或已標明。
3. **測試**：Node.js 24 下 `npm test` 通過，且正式站測試沒有被跳過。接著 `npm run validate` 通過。
4. **產物**：若改了前端或共享規則，確認建置產物來自來源，沒有手改 `TableDay.html`。`docs/index.html` 維持任務允許的狀態。
5. **環境辨識**：PR 說明已寫清這次影響的是單機試用、Pages 試用、本機預覽，還是正式站程式。Pages 試用結果不能當成共享系統驗收。
6. **正式邊界**：沒有執行 `npx wrangler deploy`、沒有改 Cloudflare 正式設定、沒有寫入正式 D1／KV、沒有對正式站做寫入操作。
7. **LINE 與金鑰**：沒有傳送真實 LINE 訊息、沒有改正式 Webhook、沒有把 Channel secret、access token、`ADMIN_KEY` 或會員資料寫進 Git、PR 或聊天。
8. **審查**：屋主或指定審查者看過 PR。通過後才由屋主合併。

合併進 `main` 之後才可能發生正式部署。`site/README.md` 寫明：Cloudflare 連結此儲存庫後，正式分支是 `main`，之後推送到 `main` 就會自動更新網站。因此：

- 開發與互審都留在獨立分支與 PR。
- 合併前把「可能更新正式站」當成預設風險來回報。
- 非正式分支應避免觸發正式建置；部署設定若要調整，另開任務並由屋主操作。

## 7. 禁止事項

開發 Agent 在未獲屋主另外授權前，遵守下列限制：

- 不直接修改或推送 `main`。
- 不合併 PR、不部署 Cloudflare、不發布或覆寫 GitHub Pages。
- 不啟動對外真實服務，不把本機無金鑰伺服器轉發到公開網址。
- 不讀取、不複製、不提交正式帳本、會員資訊、邀請碼、備份檔、`.env`、`.dev.vars`、環境 secrets。
- 不傳送 LINE 訊息，不呼叫真實 LINE Reply／Push，不改正式 Webhook。
- 不把 GitHub Pages 或單機 HTML 當成多人共享帳本。
- 不手改建置產物來取代修改來源。
- 不在未授權下改正式站資料、執行還原，或匯入真實舊帳本。

`.env.example` 只列出設定名稱，值應保持空白。正式站的 `ADMIN_KEY` 與 LINE 密鑰放在 Cloudflare Secret，不進 Git。

## 8. 建議回報範本

接手時：

```text
基準：origin/main <短 SHA>，package.json <版本>
任務：<Issue 或需求>
涉及規則：<權限／席次／帳單／LINE／部署>
未驗證假設：<例如正式站現況、真實 LINE>
計畫分支：<分支名>
```

完成時：

```text
PR：<網址>（草稿／待審）
分支：<分支名>
變更：<路徑列表>
測試：Node <版本>；npm test <結果>；npm run validate <結果>
未驗證：<項目>
發布影響：合併 main 可能觸發正式部署；本次未部署、未更新 Pages、未傳 LINE
```

## 9. 相關文件

| 文件 | 內容 |
| --- | --- |
| [`TableDay-Handoff.md`](TableDay-Handoff.md) | 產品現況、業務規則、測試基準、交接順序 |
| [`TableDay-Source/TableDay/README.md`](TableDay-Source/TableDay/README.md) | 單機試用、LINE 測試、Node 伺服器 |
| [`TableDay-Source/TableDay/site/README.md`](TableDay-Source/TableDay/site/README.md) | 正式站部署、本機預覽、備份與 LINE 選用設定 |
| [`TableDay-Source/TableDay/LINE-Login.md`](TableDay-Source/TableDay/LINE-Login.md) | Node 版 LINE 登入（正式站改用伺服器端登入，見 site/README.md） |
| [`TableDay-Source/TableDay/package.json`](TableDay-Source/TableDay/package.json) | 實際 npm 指令與版本 |
