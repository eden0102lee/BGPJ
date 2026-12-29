import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac,randomBytes} from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {launch} from '../scripts/line-local.mjs'
import {credentials,endpointFor,lineClient,webhook} from '../scripts/line-tools.mjs'
import {testFile} from '../scripts/file-store.mjs'

const id=()=>randomBytes(16).toString('hex')
const personal='U'+id(),bot='U'+id()
const fields={secret:id(),tester:personal,token:id()+'+/==',seed:true}
const url='https://line.example.org',end=url+webhook
const noLeaks=text=>{
  for(const value of [personal,bot,fields.token,fields.secret,'private-route-id'])assert.ok(!text.includes(value))
}
test('test settings accept only a tester and public HTTPS origin, never echo credentials',async()=>{
  const env=credentials(fields)
  assert.equal(env.LINE_CHANNEL_ACCESS_TOKEN,fields.token)
  for(const patch of [{tester:'@user'},{tester:''},{secret:'no'},{token:fields.token+'\nx'},{token:''}]){
    assert.throws(()=>credentials({...fields,...patch}))
  }
  for(const input of [url,url+'/',end])assert.equal(endpointFor(input),end)
  for(const input of ['https://evil.example.org/api/other',url+'?key=123','http://test.example.org','https://127.0.0.1','https://[::1]','https://u:p@line.example.org','https://admin.localhost',url+':8788',url+'/#a',url+'/../','https://user@line.example.org','https://localhost'])
    assert.throws(()=>endpointFor(input))
  const blocked=lineClient(env,async()=>new Response(fields.token,{status:401}))
  await assert.rejects(blocked.identify(),/未授權/)
  assert.equal(await blocked.inspect(),null)
  const wrong=lineClient(env,async()=>Response.json({userId:personal,basicId:'@id',displayName:'Bot'}))
  await assert.rejects(wrong.identify(),/機器人/)
  assert.throws(()=>testFile('a',''))
})
async function context(t){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'TableDay-line-'))
  const base=path.join(folder,'club.json')
  fs.writeFileSync(base,'original')
  const traffic=[],replies=[]
  let receiver='',fakeTunnel=false,onLost
  const state={forward:true,reg:{endpoint:'https://old.example.org/private-route-id',active:true}}
  const receive=async (events=[],destination=bot,signed=true)=>{
    const body=JSON.stringify({destination,events})
    const sig=createHmac('sha256',fields.secret).update(body).digest('base64')
    const response=await fetch(receiver+webhook,{method:'POST',headers:{'x-line-signature':signed?sig:'broken'},body})
    await response.text()
    return response.status
  }
  const transport=async (request,init)=>{
    const u=new URL(request)
    assert.equal(u.origin,'https://api.line.me')
    assert.equal(init.headers.Authorization,'Bearer '+fields.token)
    assert.equal(init.redirect,'error')
    const route=u.pathname.slice('/v2/bot'.length)
    traffic.push([route,init.method||'GET'])
    if(route==='/info')return Response.json({basicId:'@tableday',displayName:'測試屋',userId:bot})
    if(route==='/profile/'+personal)return Response.json({displayName:'測試者',userId:personal})
    if(route==='/channel/webhook/endpoint'){
      assert.equal(init.method,'GET')
      return Response.json(state.reg)
    }
    if(route==='/channel/webhook/test'){
      assert.equal(init.method,'POST')
      assert.deepEqual(JSON.parse(init.body),{endpoint:end})
      const code=state.forward?await receive():200
      return Response.json({success:code===200,statusCode:code})
    }
    if(route==='/message/reply'){
      replies.push(JSON.parse(init.body).messages[0].text)
      return Response.json({})
    }
    throw Error('Unexpected LINE request')
  }
  const server=await launch({port:0,receiverPort:0,directory:folder,transport,makeTunnel:async(port,lost)=>{
    assert.equal('http://127.0.0.1:'+port,receiver)
    fakeTunnel=true
    onLost=lost
    return {url:'https://board.trycloudflare.com',stop(){fakeTunnel=false;lost()}}
  }})
  t.after(()=>{
    server.close()
    assert.equal(fs.readFileSync(base,'utf8'),'original')
    for(const name of fs.readdirSync(folder)){
      const file=path.join(folder,name)
      assert.equal(path.dirname(file),folder)
      fs.unlinkSync(file)
    }
    fs.rmdirSync(folder)
  })
  const origin=server.origin
  const page=await fetch(origin+'/setup')
  const html=await page.text()
  const cookie=page.headers.get('set-cookie').split(';')[0]
  assert.match(html,/本機試跑/)
  assert.match(html,/class="scene"/)
  assert.match(html,/Your user ID/)
  assert.match(page.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/)
  const headers={origin,cookie,'content-type':'application/json','x-tableday-setup':'1'}
  async function local(action,body={},status=200,override={}){
    const response=await fetch(origin+'/local/'+action,{method:'POST',headers:{...headers,...override},body:JSON.stringify(body)})
    const text=await response.text()
    noLeaks(text)
    assert.equal(response.status,status,text)
    const data=JSON.parse(text)
    if(action==='start'&&data.running)receiver='http://127.0.0.1:'+data.port
    return data
  }
  const club=async(action,status=200)=>{
    const res=await fetch(origin+'/api/club',{method:'POST',headers:{...headers,'x-table-user':id()},body:JSON.stringify(action)})
    assert.equal(res.status,status)
    const text=await res.text();noLeaks(text)
    return JSON.parse(text)
  }
  return {local,club,html,headers,origin,traffic,state,receive,replies,folder,base,
    receiver:()=>receiver,routeTo:port=>{receiver='http://127.0.0.1:'+port},fakeTunnel:()=>fakeTunnel,lost:()=>onLost()}
}

test('localhost controls require same-origin requests and never expose secrets or write the real ledger',async t=>{
  const a=await context(t)
  await a.local('start',fields,403,{origin:'https://another.example.org'})
  await a.local('start',fields,403,{cookie:''})
  await a.local('start',fields,403,{'x-tableday-setup':''})
  await a.local('start',{...fields,tester:''},400)
  const dry=await a.local('dry')
  assert.deepEqual(dry,{seats:3,amount:300,paid:300})
  assert.equal(a.traffic.length,0)
  assert.deepEqual(fs.readdirSync(a.folder),['club.json'])
  const data=await a.local('start',fields)
  assert.equal(data.target,'existing')
  assert.equal(data.code,'101')
  assert.equal(data.profile,true)
  assert.equal(a.traffic.length,3)
  for(const route of ['/setup','/setup.js','/setup.css','/']){
    const res=await fetch(a.origin+route,{headers:{cookie:a.headers.cookie}})
    assert.equal(res.status,200)
    noLeaks(await res.text())
  }
  for(const route of ['/setup','/','/api/club','/.env','/local/status','/api/pdf',webhook]){
    assert.equal((await fetch(a.receiver()+route)).status,404)
    if(route!==webhook)assert.equal((await fetch(a.receiver()+route,{method:'POST',body:'{}'})).status,404)
  }
  assert.equal((await fetch(a.origin+webhook,{method:'POST',body:'{}'})).status,403)
  const view=await a.club({type:'load'})
  assert.ok(view.localLineSetup&&view.admin&&view.lineTest)
  assert.equal(view.events[0].cap,6)
  assert.equal(view.events[0].fee,10000)
  assert.equal(view.events[0].headcount,0)
  assert.ok(fs.existsSync(testFile(a.base,personal)))
  assert.equal((await a.local('stop')).running,false)
  await a.club({type:'load'},403)
  await a.local('start',fields)
  assert.equal((await a.club({type:'load'})).events.length,1)
})
test('check requires a local signed callback, preserves an existing webhook and checks activation independently',async t=>{
  const a=await context(t)
  await a.local('start',{...fields,seed:false})
  assert.equal((await a.club({type:'load'})).events.length,0)
  await a.local('address',{url:'http://localhost'},400)
  const s=await a.local('address',{url})
  assert.equal(s.endpoint,end)
  assert.equal(s.target,'different')
  assert.equal(await a.receive([],bot,false),401)
  assert.equal(await a.receive([],'U'+id()),403)
  assert.equal((await a.local('status')).verify,0)
  a.state.forward=false
  await a.local('verify',{},400)
  a.state.forward=true
  const checked=await a.local('verify')
  assert.ok(checked.checked)
  assert.equal(checked.verify,1)
  assert.equal(checked.reply,0)
  assert.equal(a.replies.length,0)
  a.state.reg={endpoint:end,active:false}
  const paused=await a.local('inspect')
  assert.equal(paused.target,'same')
  assert.equal(paused.enabled,false)
  a.state.reg.active=true
  assert.ok((await a.local('inspect')).enabled)
  const quick=await a.local('tunnel')
  assert.equal(quick.endpoint,'https://board.trycloudflare.com/api/line/webhook')
  assert.ok(a.fakeTunnel())
  assert.equal(quick.checked,false)
  a.lost()
  assert.ok((await a.local('status')).lost)
  await a.local('tunnel')
  await a.local('stop')
  assert.equal(a.fakeTunnel(),false)
  assert.ok(!a.traffic.some(x=>x[1]==='PUT'))
})
test('HTTP private LINE booking, bill, web review, retry and persisted reopening with no channel secrets',async t=>{
  const a=await context(t)
  await a.local('start',fields)
  const dm=text=>({source:{type:'user',userId:personal},type:'message',replyToken:id(),message:{type:'text',text,id:id()},webhookEventId:id()})
  const join=dm('參加 101 +2')
  assert.equal(await a.receive([{...join,source:{type:'group',userId:personal}},{...join,source:{type:'user',userId:'U'+id()}}]),200)
  assert.equal(a.replies.length,0)
  assert.equal(await a.receive([join,join,dm('帳單')]),200)
  assert.equal(a.replies.length,2)
  const ref=a.replies[1].match(/未付款 #([A-F0-9]{8})/)[1]
  assert.equal(await a.receive([dm('申請核銷 '+ref+' 現金')]),200)
  const data=await a.club({type:'load'})
  assert.equal(data.members.length,1)
  assert.equal(data.events[0].headcount,3)
  const month=data.events[0].date.slice(0,7)
  assert.equal(data.reports[month].paid,0)
  const after=await a.club({type:'review',kind:'claim',decision:'approved',id:data.claims[0].id})
  assert.equal(after.reports[month].paid,30000)
  assert.equal(await a.receive([dm('帳單')]),200)
  assert.match(a.replies[3],/已結清/)
  assert.equal((await a.local('status')).reply,4)
  await a.local('stop')
  const store=fs.readFileSync(testFile(a.base,personal),'utf8')
  assert.ok(!store.includes(fields.secret)&&!store.includes(fields.token))
  await a.local('start',fields)
  const restored=await a.club({type:'load'})
  assert.equal(restored.events.length,1)
  assert.equal(restored.reports[month].paid,30000)
})
test('setup page JS uses the intended controls and renders rehearsal, checks, warnings and replies',async t=>{
  const a=await context(t)
  const nodes=new Map([...a.html.matchAll(/ id="([^"]+)"/g)].map(([,name])=>[name,{classList:{toggle(){}},querySelector(){return this},reset(){},scrollIntoView(){}}]))
  const node=k=>{assert.ok(nodes.has(k),'Unknown control '+k);return nodes.get(k)}
  const page=vm.createContext({
    document:{getElementById:node,querySelectorAll:()=>[],addEventListener(){}},
    window:{scrollTo(){},addEventListener(){}},setInterval(){},confirm:()=>true,
    fetch:(route,options)=>fetch(a.origin+route,{...options,headers:{...options.headers,origin:a.origin,cookie:a.headers.cookie}})
  })
  const script=await (await fetch(a.origin+'/setup.js')).text()
  await vm.runInContext(script,page)
  const run=code=>vm.runInContext(code,page)
  assert.equal(node('state').textContent,'待設定',node('alert').textContent)
  await node('dry').onclick()
  assert.match(node('dryResult').textContent,/試跑通過/)
  for(const k of ['secret','tester','token'])node(k).value=fields[k]
  node('seed').checked=true
  node('start').onsubmit({preventDefault(){}})
  for(let i=0;i<100&&run('busy');i++)await new Promise(resolve=>setTimeout(resolve,5))
  assert.equal(node('connected').hidden,false)
  a.routeTo(run('state.port'))
  assert.match(node('directions').textContent,/參加 101 \+2/)
  await run("act(el('go'),'address',{url:'https://line.example.org'})")
  assert.match(node('registered').textContent,/指向別處/)
  await node('verify').onclick()
  assert.equal(node('stageHook').className,'ok')
  assert.notEqual(node('stageMessage').className,'ok')
  await run("act(el('stop'),'stop')")
  assert.equal(node('credentials').hidden,false)
})
