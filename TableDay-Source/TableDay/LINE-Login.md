# 會員使用 LINE 登入

1. 在與官方帳號相同的 Provider 建立 LINE Login 網頁頻道及 LIFF，勾選 openid、profile。Endpoint URL 設為 Node 服務的 HTTPS 首頁，包含結尾斜線。請勿填入 Webhook 或靜態 HTML 網址。
2. 伺服器設定 PUBLIC_URL、至少 24 碼的隨機 ADMIN_KEY、LINE_LOGIN_CHANNEL_ID、LIFF_ID。使用 Node.js 22 或 24 執行 node --env-file=.env server.mjs。只有其中一項登入設定時，會員入口會暫停使用。網站登入不需 Messaging API 密鑰。
3. 新會員從屋主的邀請連結加入。舊網站會員請使用原裝置、原瀏覽器及同一網站網域開啟有效邀請，核對兩個名稱和會員編號後確認綁定。已存在的 LINE 會員直接登入，不會合併兩筆獨立會員。單機 HTML 的示範資料無法透過登入搬移。
4. 已綁定會員可從首頁點「使用 LINE 登入」，或開啟 /?member=1。會員可在「我的空間」登出。主辦人仍以管理金鑰登入。
