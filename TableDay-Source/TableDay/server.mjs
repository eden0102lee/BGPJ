import http from 'node:http'
import {fileStore,testFile} from './scripts/file-store.mjs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {webcrypto} from 'node:crypto'
import {spawn} from 'node:child_process'
import './scripts/build.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const {default:app}=await import('./dist/server/index.js')
const root=fileURLToPath(new URL('.',import.meta.url))
const port=Number(process.env.PORT||8787)
const endpoint=process.env.PUBLIC_URL?new URL(process.env.PUBLIC_URL):null
const host=process.env.HOST||'127.0.0.1'
const admin=process.env.ADMIN_KEY
if((host!=='127.0.0.1'||endpoint)&&(!admin||admin.length<24||endpoint?.protocol!=='https:'))throw Error('對外部署需設定 HTTPS PUBLIC_URL 與至少 24 碼 ADMIN_KEY，並由反向代理保護管理入口。')
const tester=(process.env.LINE_TEST_USER_ID||'').trim()
if(tester||process.argv.includes('--line-test')){
  if(!/^U[0-9a-f]{32}$/.test(tester))throw Error('單人測試需設定 LINE_TEST_USER_ID，請使用個人 Your user ID。')
  if(!endpoint||!admin||!process.env.LINE_CHANNEL_SECRET||!process.env.LINE_CHANNEL_ACCESS_TOKEN)throw Error('LINE 單人測試需設定 HTTPS PUBLIC_URL、ADMIN_KEY、LINE_CHANNEL_SECRET 及 LINE_CHANNEL_ACCESS_TOKEN。')
  console.log('LINE 單人測試 · 只接受指定使用者的私訊 · 使用獨立測試帳本')
}
const base=process.env.TABLEDAY_DB||path.join(root,'.data','club.json')
const DB=fileStore(tester?testFile(base,tester):base)
const server=http.createServer(async (input,output)=>{
  try{
    const local='127.0.0.1:'+port
    if(![local,'localhost:'+port,endpoint?.host].filter(Boolean).includes(input.headers.host)||!/^\/(?![/\\])/.test(input.url)){output.writeHead(403);return output.end()}
    const origin=(endpoint?.host===input.headers.host?endpoint.origin:'http://'+input.headers.host)
    const req=new Request(origin+input.url,{method:input.method,headers:input.headers,...(['GET','HEAD'].includes(input.method)?{}:{body:input,duplex:'half'})})
    const resp=await app.fetch(req,{DB,NODE_SERVICE:true,LINE_TEST_USER_ID:tester,LOCAL_ADMIN:!admin&&!endpoint&&host==='127.0.0.1',ADMIN_KEY:admin,
      LIFF_ID:process.env.LIFF_ID,LINE_LOGIN_CHANNEL_ID:process.env.LINE_LOGIN_CHANNEL_ID,LINE_CHANNEL_SECRET:process.env.LINE_CHANNEL_SECRET,LINE_CHANNEL_ACCESS_TOKEN:process.env.LINE_CHANNEL_ACCESS_TOKEN,LINE_ADMIN_USER_ID:process.env.LINE_ADMIN_USER_ID,LINE_GROUP_ID:process.env.LINE_GROUP_ID})
    output.writeHead(resp.status,Object.fromEntries(resp.headers))
    output.end(Buffer.from(await resp.arrayBuffer()))
  }catch{output.writeHead(500);output.end('Request failed')}
})
server.listen(port,host,()=>{
  const local='http://127.0.0.1:'+port+'/'
  console.log('揪一桌 '+(endpoint?.origin||local))
  if(process.argv.includes('--open')&&process.platform==='win32'&&!endpoint)spawn('explorer.exe',[local],{windowsHide:true,stdio:'ignore'}).unref()
})
