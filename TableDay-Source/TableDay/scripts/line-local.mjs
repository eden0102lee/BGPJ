import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import {once} from 'node:events'
import {randomBytes,webcrypto} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {fileStore,testFile} from './file-store.mjs'
import {webhook,SetupError,credentials,endpointFor,lineClient,cloudflared,quickTunnel} from './line-tools.mjs'
import app from '../dist/server/index.js'
import {tableDay} from '../dist/test-lib.mjs'
import {rehearsal} from './line-rehearsal.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const D=tableDay(), host='127.0.0.1'
const root=fileURLToPath(new URL('../',import.meta.url))
const load=name=>fs.readFileSync(path.join(root,name),'utf8')
const artwork=load('client/art.js')
const template=load('setup/index.html')
  .replace('<!--LOGO-->',()=>artwork.match(/const logo=\x60([^\x60]+)\x60/)[1])
  .replace('<!--SCENE-->',()=>artwork.match(/const scene=\x60([^\x60]+)\x60/)[1])
const assets=new Map([['/setup',['text/html',template]],['/setup.js',['text/javascript',load('setup/setup.js')]],['/setup.css',['text/css',load('setup/setup.css')]]])
const key=()=>randomBytes(32).toString('hex')
function json(out,obj,status=200){
  out.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
  out.end(JSON.stringify(obj))
}
async function forward(req,out,env,url,extra={}){
  const method=req.method
  const init={method,headers:{...req.headers,...extra}}
  if(method==='POST')Object.assign(init,{body:req,duplex:'half'})
  const resp=await app.fetch(new Request(url,init),env)
  const bytes=Buffer.from(await resp.arrayBuffer())
  const headers=Object.fromEntries(resp.headers)
  if(method==='GET')headers['referrer-policy']='same-origin'
  out.writeHead(resp.status,headers);out.end(bytes)
  return resp.status
}
async function readForm(req){
  const parts=[]
  let count=0
  for await(const chunk of req){
    if((count+=chunk.length)>12288)throw new SetupError('欄位長度超出上限。')
    parts.push(chunk)
  }
  try{const body=JSON.parse(Buffer.concat(parts).toString('utf8'));if(body&&typeof body==='object')return body}catch{}
  throw new SetupError('請重新載入設定頁。')
}
async function listen(server,port){
  server.requestTimeout=20000
  server.headersTimeout=12000
  server.listen(port,host)
  await once(server,'listening')
  return server.address().port
}
function shut(server){
  if(server?.listening){server.close();server.closeAllConnections?.()}
}
const sampleTitle='LINE 測試桌遊夜'
async function seed(env){
  // Only called from the local assistant. Reuse an existing test event on a restart.
  const call=async body=>{
    const req=new Request('http://localhost/api/club',{method:'POST',headers:{'x-admin':env.ADMIN_KEY,'x-table-user':D.uid()},body:JSON.stringify(body)})
    const result=await app.fetch(req,env)
    if(!result.ok)throw new SetupError('無法開啟獨立測試帳本，請檢查 .data 的讀寫權限與內容。')
    const data=await result.json()
    if(!data.lineTest||!data.admin)throw new SetupError('請確認單人模式已啟用。')
    return data
  }
  const db=await call({type:'load'})
  const existing=D.sorted(db.events).find(e=>e.title===sampleTitle&&e.date>=D.day()&&D.status(e)==='報名中'&&e.fee===10000&&e.cap-e.headcount>=3)
  if(existing)return existing.code
  for(let i=1;i<=14;i++){
    const event={title:sampleTitle,date:D.plus(D.day(),i),start:'19:00',end:'22:00',cap:6,art:1,fee:10000,note:'單人測試專用，不需實際付款。'}
    if(!D.conflict(db,event))return (await call({type:'save',event})).result
  }
  throw new SetupError('未來兩週找不到可用的晚間時段。請取消勾選測試活動，進入帳本自行選時間。')
}
export async function launch({port=8788,receiverPort=8789,directory=path.join(root,'.data'),transport=fetch,makeTunnel=quickTunnel}={}){
  let active=null, busy=false, closing=false, uiPort
  const session='td_setup='+key()
  const origin=()=>'http://'+host+':'+uiPort
  const base=path.join(directory,'club.json')
  function snapshot(){
    const common={running:!!active,port:active?.port??receiverPort,hasCloudflared:!!cloudflared()}
    if(!active)return common
    const {bot,endpoint,registered,signals,profile,code,tunnel,lost}=active
    return {...common,bot:bot.name+'  '+bot.basic,profile,code,endpoint,tunnel:!!tunnel,lost,
      target:!registered?'unknown':!registered.endpoint?'empty':!endpoint?'existing':registered.endpoint===endpoint?'same':'different',
      enabled:registered?.active===true,...signals}
  }
  function clearAddress(a){
    const old=a.tunnel
    a.tunnel=null
    old?.stop()
    a.endpoint=''
    a.lost=false
    a.signals={verify:0,private:0,reply:0,error:0,checked:false}
  }
  function stop(){
    if(!active)return
    const a=active
    active=null
    clearAddress(a)
    a.cancel.abort()
    shut(a.receiver)
  }
  async function start(input){
    if(active)throw new SetupError('已有測試進行中。更換頻道前請先停止。')
    const config=credentials(input)
    const endpoint=endpointFor(input.url)
    const client=lineClient(config,transport)
    const bot=await client.identify()
    const [registered,profile]=await Promise.all([client.inspect(),client.profile()])
    const a={client,bot,registered,profile,code:'',cancel:new AbortController()}
    clearAddress(a)
    a.endpoint=endpoint
    const env={...config,NODE_SERVICE:true,LOCAL_LINE_SETUP:true,LINE_BOT_ID:bot.id,ADMIN_KEY:key(),
      DB:fileStore(testFile(base,config.LINE_TEST_USER_ID)),
      lineFetch:(url,opts)=>transport(url,{...opts,redirect:'error',signal:AbortSignal.any([a.cancel.signal,AbortSignal.timeout(15000)])}),
      lineSignal:k=>{a.signals[k]++;if(k==='private'||k==='verify')a.signals.error=0}
    }
    a.env=env
    // The forwarded listener has NO routes for local controls, files or the ledger.
    a.receiver=http.createServer(async (req,out)=>{
      if(active!==a||req.method!=='POST'||req.url!==webhook)return json(out,{},404)
      try{
        const status=await forward(req,out,env,'http://localhost'+webhook)
        if([401,403,502].includes(status))a.signals.error=status
      }catch{if(!out.headersSent)json(out,{},500);else out.destroy()}
    })
    try{
      a.port=await listen(a.receiver,receiverPort)
      if(input.seed===true)a.code=await seed(env)
      if(closing)throw new SetupError('服務停止中。')
      active=a
    }catch(err){
      shut(a.receiver)
      if(err.code==='EADDRINUSE')throw new SetupError('接收埠已在使用中，請先確認是否開了兩個測試工具。')
      throw err
    }
  }
  async function change(action,input){
    if(action==='start')return start(input)
    if(action==='stop')return stop()
    const a=active
    if(!a)throw new SetupError('請先檢查 LINE 頻道並啟動測試。')
    if(action==='address'){
      const url=endpointFor(input.url)
      if(!url)throw new SetupError('請輸入 HTTPS 網址。')
      if(url!==a.endpoint){clearAddress(a);a.endpoint=url}
    }else if(action==='tunnel'){
      if(a.tunnel)throw new SetupError('臨時網址已建立。')
      let handle
      handle=await makeTunnel(a.port,()=>{
        if(!handle||a.tunnel!==handle)return
        a.tunnel=null;clearAddress(a);a.lost=true
      },a.cancel.signal)
      if(active!==a||closing){handle.stop();return}
      clearAddress(a)
      a.tunnel=handle;a.endpoint=endpointFor(handle.url)
    }else if(action==='inspect'){
      [a.registered,a.profile]=await Promise.all([a.client.inspect(),a.client.profile()])
    }else if(action==='verify'){
      a.signals.checked=false
      const before=a.signals.verify
      await a.client.test(a.endpoint)
      if(a.signals.verify<=before)throw new SetupError('LINE 收到回應，但這台電腦未收到新的有效驗證。請檢查轉送網址與埠號。')
      a.signals.checked=true
    }else throw new SetupError('找不到此操作。')
  }
  const ui=http.createServer(async (req,out)=>{
    const route=req.url
    try{
      if(req.headers.host!==host+':'+uiPort||req.socket.remoteAddress!==host||
         (req.headers.origin&&req.headers.origin!==origin()))return json(out,{},403)
      if(req.method==='GET'&&assets.has(route)){
        const [type,content]=assets.get(route)
        if(route==='/setup')out.setHeader('Set-Cookie',session+'; HttpOnly; SameSite=Strict; Path=/')
        out.writeHead(200,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin',
          'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin',
          'Content-Security-Policy':"default-src 'none'; img-src data:; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"})
        return out.end(content)
      }
      const authorized=(req.headers.cookie||'').split(/;\s*/).includes(session)
      if(req.method==='GET'&&route==='/'){
        if(!active||!authorized){out.writeHead(302,{Location:'/setup','Cache-Control':'no-store'});return out.end()}
        return await forward(req,out,active.env,origin()+'/')
      }
      if(req.method!=='POST')return json(out,{},404)
      if(!authorized||req.headers.origin!==origin())return json(out,{},403)
      if(active&&['/api/club','/api/pdf'].includes(route)){
        if(req.headers['x-invite'])return json(out,{},403)
        return await forward(req,out,active.env,origin()+route,{'x-admin':active.env.ADMIN_KEY})
      }
      if(!route.startsWith('/local/')||req.headers['x-tableday-setup']!=='1'||
        req.headers['content-type']!=='application/json')return json(out,{},403)
      const action=route.slice(7)
      const input=await readForm(req)
      if(action==='dry'&&!active&&!busy){
        try{return json(out,await rehearsal())}catch{throw new SetupError('本機試跑未通過，請執行 npm test 查看測試結果。')}
      }
      if(action!=='status'){
        if(busy)return json(out,{error:'前一項檢查仍在進行。'},409)
        busy=true
        try{await change(action,input)}finally{busy=false}
      }
      json(out,snapshot())
    }catch(e){
      if(out.headersSent)return out.destroy()
      json(out,{error:e instanceof SetupError?e.message:'操作失敗，請檢查本機檔案權限及網路。'},400)
    }
  })
  uiPort=await listen(ui,port)
  return {origin:origin(),close:()=>{closing=true;stop();shut(ui)}}
}
