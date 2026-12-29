// Formal hosted Worker rehearsal: one fresh ledger, two independent mock LINE users, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac,webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import app from '../dist/site/worker.js'
import {openDatabase} from '../site/dev.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const C=tableDay(),origin='https://line-rehearsal.example',secret='fixture-webhook-secret'
const ids={old:{sub:'U'+'a'.repeat(32),name:'既有測試會員'},fresh:{sub:'U'+'b'.repeat(32),name:'新測試會員'}}
const proof=n=>String(n).padStart(64,'a'),salt='0'.repeat(32)
const sqlite=await openDatabase().then(db=>{db.close();return true},()=>false)
const site=(name,fn)=>test(name,{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},fn)
async function rehearsal(t){
  const DB=await openDatabase(),ADMIN_KEY='fixture-owner-key-not-real-0123456789'
  const env={DB,ADMIN_KEY,LINE_LOGIN_CHANNEL_ID:'901',LINE_LOGIN_CHANNEL_SECRET:'fixture-login-secret',
    LINE_CHANNEL_SECRET:secret,LINE_CHANNEL_ACCESS_TOKEN:'fixture-access-token',LINE_PUSH_ENABLED:'false'}
  const replies=[],pushes=[],usedTokens=new Set()
  let next=0
  // All external calls must use the explicit fake LINE transport. An accidental native fetch fails offline.
  const originalFetch=globalThis.fetch
  globalThis.fetch=async()=>{throw Error('Network is forbidden in formal LINE rehearsal')}
  t.after(()=>{globalThis.fetch=originalFetch;DB.close()})
  env.lineFetch=async(url,init)=>{
    const path=new URL(url).pathname
    assert.equal(new URL(url).origin,'https://api.line.me')
    if(path==='/oauth2/v2.1/token'){
      const key=init.body.get('code').replace(/^fixture-code-/,'')
      assert.ok(ids[key]);assert.equal(init.body.get('redirect_uri'),origin+'/api/auth/line/callback')
      return Response.json({id_token:'fixture-id-'+key})
    }
    if(path==='/oauth2/v2.1/verify'){
      const key=init.body.get('id_token').replace(/^fixture-id-/,'')
      assert.ok(ids[key]);assert.equal(init.body.get('client_id'),env.LINE_LOGIN_CHANNEL_ID)
      return Response.json({...ids[key],iss:'https://access.line.me',aud:env.LINE_LOGIN_CHANNEL_ID,
        nonce:init.body.get('nonce'),exp:Math.floor(Date.now()/1000)+60})
    }
    if(path.startsWith('/v2/bot/profile/')){
      const who=Object.values(ids).find(x=>x.sub===path.split('/').at(-1))
      assert.ok(who);return Response.json({userId:who.sub,displayName:who.name})
    }
    assert.equal(init.headers.Authorization,'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN)
    const body=JSON.parse(init.body)
    if(path==='/v2/bot/message/reply'){
      assert.ok(!usedTokens.has(body.replyToken));usedTokens.add(body.replyToken)
      replies.push(body);return Response.json({})
    }
    if(path==='/v2/bot/message/push'){
      assert.match(init.headers['X-Line-Retry-Key'],/^[a-f0-9-]{36}$/)
      pushes.push(body);return Response.json({})
    }
    throw Error('Unexpected mocked LINE request')
  }
  function browser(){
    const cookies=new Map()
    async function request(path,body={},method='POST'){
      const response=await app.fetch(new Request(origin+path,{method,headers:{origin,cookie:[...cookies].map(([k,v])=>k+'='+v).join('; ')},...(method==='POST'?{body:JSON.stringify(body)}:{})}),env)
      for(const line of response.headers.getSetCookie()){const [,key,value]=line.match(/^([^=]+)=([^;]*)/);value?cookies.set(key,value):cookies.delete(key)}
      const value=await response.text()
      return {status:response.status,location:response.headers.get('location'),data:value.startsWith('{')?JSON.parse(value):value}
    }
    return {request,auth:(a,b)=>request('/api/auth/'+a,b),club:a=>request('/api/club',a),admin:a=>request('/api/admin',a)}
  }
  async function line(browser,key,a={}){
    const start=await browser.auth('line',a)
    assert.equal(start.status,200)
    const authorize=new URL(start.data.url)
    assert.equal(authorize.origin,'https://access.line.me')
    assert.equal(authorize.searchParams.get('redirect_uri'),origin+'/api/auth/line/callback')
    assert.deepEqual(authorize.searchParams.get('scope').split(' ').sort(),['openid','profile'])
    const done=await browser.request('/api/auth/line/callback?code=fixture-code-'+key+'&state='+encodeURIComponent(authorize.searchParams.get('state')),{},'GET')
    assert.equal(done.status,302)
    return done.location
  }
  async function dm(key,text){
    const sequence=++next,replyToken='fixture-reply-'+sequence
    const payload=JSON.stringify({events:[{type:'message',mode:'active',timestamp:Date.now(),webhookEventId:'fixture-event-'+sequence,replyToken,
      source:{type:'user',userId:ids[key].sub},message:{type:'text',id:'fixture-msg-'+sequence,text}}]})
    const sig=createHmac('sha256',secret).update(payload).digest('base64'),n=replies.length
    const response=await app.fetch(new Request(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':sig},body:payload}),env)
    assert.equal(response.status,200,await response.text())
    assert.equal(replies.length,n+1)
    assert.equal(replies.at(-1).replyToken,replyToken)
    return replies.at(-1).messages[0].text
  }
  const owner=browser()
  assert.equal((await owner.auth('owner',{key:ADMIN_KEY,username:'fixture-owner',salt,proof:proof(1)})).status,200)
  const {invite}=(await owner.club({type:'load'})).data
  const load=async b=>{const r=await b.club({type:'load'});assert.equal(r.status,200);return r.data}
  const event=async(title,offset)=>{const r=await owner.club({type:'save',event:{title,date:C.plus(C.day(),offset),start:'19:00',end:'22:00',cap:8,fee:10000,art:0,note:''}});assert.equal(r.status,200);return r.data.result}
  return {env,owner,browser,line,dm,load,event,invite,pushes,DB,replies}
}

site('formal LINE hosted rehearsal: two member identities, shared private commands, manual claims and one opt-in unpaid reminder',async t=>{
  const r=await rehearsal(t),{owner,env,browser,line,dm,load,event,invite,pushes}=r
  const first=await event('第一場測試',3),second=await event('第二場測試',4),third=await event('第三場測試',5)
  const old=browser()
  assert.equal((await old.auth('register',{invite,name:'原帳號暱稱',username:'existing',salt,proof:proof(2)})).status,200)
  assert.equal((await old.club({type:'join',code:first,extra:1})).status,200)
  const before=await load(old),oldId=before.me.id,oldBill=before.bills[0]
  assert.equal(oldBill.amount,20000)
  assert.match(decodeURIComponent(await line(old,'old',{bind:true})),/已連結 LINE/)
  const oldDevice=browser()
  assert.equal(await line(oldDevice,'old'),'/')
  let oldView=await load(oldDevice)
  assert.equal(oldView.me.id,oldId);assert.equal(oldView.me.kind,'line')
  assert.equal(oldView.bills[0].ref,oldBill.ref);assert.equal(oldView.bills[0].amount,20000)
  assert.equal(oldView.account.password,true)

  const fresh=browser()
  assert.equal(await line(fresh,'fresh',{invite}),'/')
  let freshView=await load(fresh),newId=freshView.me.id
  assert.notEqual(newId,oldId);assert.equal(freshView.me.role,'member');assert.equal(freshView.account.password,false)
  assert.equal((await load(owner)).members.length,2)
  assert.match(await dm('fresh','活動'),/第一場測試/)
  assert.match(await dm('fresh','參加 '+first+' +2'),/\$300/)
  assert.match(await dm('fresh','到離 '+first+' 19:10 21:50 假資料晚到'),/報名已更新/)
  freshView=await load(fresh)
  let seat=freshView.events.find(e=>e.code===first).people.find(p=>p.mine)
  assert.equal(C.party(seat),3);assert.equal(seat.arrival,'19:10');assert.equal(seat.departure,'21:50');assert.equal(seat.memo,'假資料晚到')
  assert.equal((await load(owner)).events.find(e=>e.code===first).headcount,5)
  assert.match(await dm('fresh','我的活動'),/19:10.*21:50/)
  const oldText=await dm('old','帳單'),newText=await dm('fresh','帳單')
  assert.match(oldText,/待付款 \$200/);assert.doesNotMatch(oldText,/新測試會員/)
  assert.match(newText,/待付款 \$300/);assert.doesNotMatch(newText,/既有測試會員/)

  // Only the owner's manual confirmation settles a claim. No actual payment occurs.
  assert.match(await dm('old','申請核銷 '+C.ref(oldBill.ref)+' 轉帳 假資料'),/待核銷/)
  assert.equal((await load(oldDevice)).bills[0].waiting,true)
  let pending=(await load(owner)).claims.find(c=>c.ref===oldBill.ref&&c.state==='pending')
  assert.equal((await owner.club({type:'approveClaims',ids:[pending.id]})).status,200)
  assert.equal((await load(oldDevice)).bills[0].paid,true)
  assert.match(await dm('old','我的申請'),/已核銷/)

  assert.match(await dm('fresh','同行 '+first+' +1'),/\$200/)
  freshView=await load(fresh)
  const bill=freshView.bills.find(b=>b.code===first)
  assert.equal(bill.amount,20000)
  assert.match(await dm('fresh','申請核銷 '+C.ref(bill.ref)+' 現金 假資料'),/待核銷/)
  pending=(await load(owner)).claims.find(c=>c.ref===bill.ref&&c.state==='pending')
  assert.equal((await owner.club({type:'review',kind:'claim',id:pending.id,decision:'rejected',reason:'測試未核對'})).status,200)
  assert.match(await dm('fresh','我的申請'),/已退回[\s\S]*測試未核對/)
  assert.equal((await load(fresh)).bills.find(b=>b.ref===bill.ref).waiting,false)
  assert.match(await dm('fresh','申請核銷 '+C.ref(bill.ref)+' 現金 假資料再次送審'),/待核銷/)
  assert.match(await dm('fresh','參加 '+second+' +0'),/\$100/)
  assert.match(await dm('fresh','參加 '+third+' +1'),/\$200/)
  const orderId=(await owner.club({type:'manual',order:{shop:'合成便當店',date:C.day(),clock:'12:00',
    items:[{name:'測試新會員餐點',label:'合成餐點',qty:1,amount:14500}],fees:[]}})).data.result
  assert.equal((await owner.club({type:'linkFood',orderId,name:'測試新會員餐點',member:newId})).status,200)
  freshView=await load(fresh)
  assert.equal(freshView.bills.filter(b=>!b.paid&&!b.waiting).reduce((n,b)=>n+b.amount,0),44500)
  assert.equal(freshView.bills.filter(b=>b.waiting).reduce((n,b)=>n+b.amount,0),20000)

  assert.equal((await owner.admin({type:'load'})).data.system.linePush,false)
  assert.equal((await owner.admin({type:'lineReminder',id:newId})).status,503)
  assert.equal(pushes.length,0)
  env.LINE_PUSH_ENABLED='true' // Fake transport only; actual enabling requires owner authorization.
  assert.equal((await fresh.admin({type:'lineReminder',id:newId})).status,403)
  assert.equal((await owner.admin({type:'lineReminder',id:newId})).data.status,'accepted')
  assert.equal(pushes.length,1);assert.equal(pushes[0].to,ids.fresh.sub)
  const message=pushes[0].messages[0]
  assert.match(message.text,/第二場測試/);assert.match(message.text,/第三場測試/);assert.match(message.text,/合成便當店/)
  assert.match(message.text,/合計應付 \$445/)
  assert.doesNotMatch(message.text,/第一場測試|既有測試會員/)
  assert.equal(message.quickReply.items[0].action.uri,origin+'/#page=5')
  assert.equal((await owner.admin({type:'lineReminder',id:newId})).data.status,'skipped')
  assert.equal(pushes.length,1)
  const reminderDevice=browser()
  assert.equal(await line(reminderDevice,'fresh',{page:5}),'/#page=5')
  const reminderView=await load(reminderDevice)
  assert.equal(reminderView.me.id,newId);assert.equal(reminderView.reminder.total,44500)
  const items=reminderView.bills.filter(b=>!b.paid&&!b.waiting).map(b=>({ref:b.ref,amount:b.amount}))
  assert.equal((await reminderDevice.club({type:'claimMany',items,method:'現金',memo:'全部假資料'})).status,200)
  const idsToReview=(await load(owner)).claims.filter(c=>c.author===newId&&c.state==='pending').map(c=>c.id)
  assert.equal(idsToReview.length,4)
  assert.equal((await owner.club({type:'approveClaims',ids:idsToReview})).status,200)
  assert.ok((await load(fresh)).bills.every(b=>b.paid&&!b.waiting))
  assert.match(await dm('fresh','帳單'),/待付款 \$0 · 待核銷 \$0/)
  assert.equal((await owner.admin({type:'lineReminder',id:newId})).data.reason,'沒有待付款項')
  assert.equal(pushes.length,1)
})

site('formal LINE private invite creates a member whose later web login needs no second invitation or duplicate membership',async t=>{
  const {owner,browser,line,dm,load,event,invite}=await rehearsal(t)
  const code=await event('私訊邀請測試',3)
  assert.match(await dm('fresh','活動'),/邀請/)
  assert.equal((await load(owner)).members.length,0)
  await dm('fresh','加入 '+invite)
  const created=(await load(owner)).members
  assert.equal(created.length,1);assert.equal(created[0].kind,'line')
  assert.match(await dm('fresh','參加 '+code+' +1'),/\$200/)
  const device=browser()
  assert.equal(await line(device,'fresh'),'/')
  const view=await load(device)
  assert.equal(view.me.id,created[0].id);assert.equal(view.bills[0].amount,20000)
  assert.equal((await load(owner)).members.length,1)
  const secondDevice=browser()
  assert.equal(await line(secondDevice,'fresh'),'/')
  assert.equal((await load(secondDevice)).bills[0].ref,view.bills[0].ref)
})

site('returning member LINE journey: explicit party total, useful unpaid recovery and cancelled bind',async t=>{
  const {owner,browser,line,dm,load,event,invite}=await rehearsal(t)
  const old=browser()
  assert.equal((await old.auth('register',{invite,name:'既有合成會員',username:'returning',salt,proof:proof(9)})).status,200)
  assert.match(await dm('old','你好'),/已有會員帳號[\s\S]*我的空間[\s\S]*首次加入[\s\S]*邀請指令/)
  const start=await old.auth('line',{bind:true})
  const state=new URL(start.data.url).searchParams.get('state')
  const cancelled=await old.request('/api/auth/line/callback?error=access_denied&state='+state,{},'GET')
  assert.match(decodeURIComponent(cancelled.location),/尚未連結/)
  assert.equal((await load(old)).me.kind,'web')
  assert.match(decodeURIComponent(await line(old,'old',{bind:true})),/已連結 LINE/)
  const first=await event('總人數合成',3),second=await event('裸數字合成',4),third=await event('同行合成',5)
  assert.match(await dm('old','參加 '+first+' 3人'),/應付 \$300/)
  assert.match(await dm('old','參加 '+second+' 3'),/明確指定總參加人數/)
  assert.match(await dm('old','參加 '+second+' 0人'),/明確指定總參加人數/)
  assert.match(await dm('old','參加 '+second+' 19:15 21:50'),/10 分鐘/)
  assert.match(await dm('old','參加 '+third+' ＋２'),/應付 \$300/)
  const view=await load(old)
  assert.equal(C.party(view.events.find(e=>e.code===first).people.find(p=>p.mine)),3)
  assert.equal(view.events.find(e=>e.code===second).people.some(p=>p.mine),false)
  assert.equal(view.bills.length,2)
  for(const command of ['我已付款','申請核銷','付款']){
    const answer=await dm('old',command)
    assert.match(answer,/待付款 \$600/)
    assert.match(answer,/#page=5/)
  }
  assert.match(await dm('old','付款方式'),/屋主[\s\S]*申請核銷[\s\S]*#page=5/)
  const bill=view.bills.find(b=>b.code===first)
  assert.match(await dm('old','付款 '+C.ref(bill.ref)),/已付款再選擇[\s\S]*#page=5/)
  assert.match(await dm('old','申請核銷 '+C.ref(bill.ref)+' 現金'),/待核銷/)
  assert.match(await dm('old','我的申請'),/待核銷/)
  assert.match(await dm('old','撤回申請'),/我的申請[\s\S]*#page=5/)
  assert.equal((await load(old)).bills.find(b=>b.ref===bill.ref).waiting,true)
  assert.match(await dm('old','網站'),/https:\/\/line-rehearsal\.example\//)
})

site('LINE stale bill code recovers current unpaid selections without stale method actions',async t=>{
  const {owner,browser,line,dm,load,event,invite,replies}=await rehearsal(t)
  const old=browser(),fresh=browser(),first=await event('合成舊帳單',3),second=await event('合成目前帳單',4),third=await event('其他會員帳單',5)
  await line(old,'old',{invite});await line(fresh,'fresh',{invite})
  await old.club({type:'join',code:first,extra:0});await old.club({type:'join',code:second,extra:1});await fresh.club({type:'join',code:third})
  let oldView=await load(old)
  const a=oldView.bills.find(b=>b.code===first),b=oldView.bills.find(b=>b.code===second),other=(await load(fresh)).bills[0]
  const options=()=>replies.at(-1).messages[0].quickReply.items.map(x=>x.action)
  const current=C.ref(b.ref),former=C.ref(a.ref)
  assert.match(await dm('old','付款 '+former),/已付款再選擇/)
  assert.ok(options().some(x=>x.data==='申請核銷 '+former+' 現金'))
  assert.match(await dm('old','申請核銷 '+former+' 現金'),/待核銷/)
  for(const wrong of [former,'00000000',C.ref(other.ref)]){
    const result=await dm('old','付款 '+wrong)
    assert.match(result,/重新選擇自己的待付款帳單/)
    assert.match(result,new RegExp(current))
    assert.match(result,/#page=5/)
    assert.doesNotMatch(result,/其他會員帳單/)
    assert.ok(options().some(x=>x.data==='付款 '+current))
    assert.ok(options().every(x=>!x.data.startsWith('申請核銷 ')))
  }
  const retry=await dm('old','申請核銷 '+former+' 現金')
  assert.match(retry,/已送審/)
  assert.equal((await load(owner)).claims.length,1)
  assert.match(await dm('old','申請核銷 '+current+' 現金'),/待核銷/)
  const none=await dm('old','付款 '+current)
  assert.match(none,/目前沒有可在 LINE 申請核銷的帳單/)
  assert.match(none,/#page=5/)
  assert.ok(options().every(x=>!x.data.startsWith('申請核銷 ')&&!x.data.startsWith('付款 ')))
  assert.equal((await load(old)).bills.every(b=>b.waiting&&!b.paid),true)
})

site('LINE ambiguous count and malformed time arguments fail before signup, while prose survives',async t=>{
  const {browser,line,dm,load,event,invite}=await rehearsal(t),old=browser()
  await line(old,'old',{invite})
  const code=await event('合成語法檢查',3)
  for(const tail of ['3.5人','三人','2位','1e1','3','0人','3人 +1','3人+1','3人,4人','3人、4人','3人 / 4人','3人／4人','３人；４人','+2 / +3','3人 | 4人','3人 & 三位','3人 4人','+2 3人','3人 三位','19:00-21:00','3人 19:00–21:00','19:10','3人 19:15 21:50']){
    const result=await dm('old','參加 '+code+' '+tail)
    assert.match(result,/請明確指定|請輸入兩個到離時間|10 分鐘/,tail)
    const current=await load(old)
    assert.equal(current.events.find(e=>e.code===code).people.some(p=>p.mine),false,tail)
    assert.equal(current.bills.length,0,tail)
  }
  for(const [i,tail,total,arrival,departure,memo] of [
    [0,'３人',3,'','',''],
    [1,'3 人',3,'','',''],
    [2,'+ ２',3,'','',''],
    [3,'＋０',1,'','',''],
    [4,'3人 19:10 21:50 晚到',3,'19:10','21:50','晚到'],
    [5,'3人 備註 4人會在旁觀戰',3,'','','備註 4人會在旁觀戰'],
    [6,'帶桌遊，3號桌',1,'','','帶桌遊,3號桌'],
    [7,'3人 19:00 21:00 備註 2位稍晚',3,'19:00','21:00','備註 2位稍晚'],
    [8,'3人 - 21:00',3,'','21:00',''],
    [9,'3人 19:10 -',3,'19:10','',''],
    [10,'3人 / 4號桌',3,'','','/ 4號桌'],
    [11,'3人 備註 3人、4人僅為桌遊名稱',3,'','','備註 3人、4人僅為桌遊名稱'],
    [12,'3人 19:00 21:00 備註 外帶、飲料/點心',3,'19:00','21:00','備註 外帶、飲料/點心']
  ]){
    const e=await event('合成合法語法 '+i,4+i)
    assert.match(await dm('old','參加 '+e+' '+tail),new RegExp('應付 \\$'+total*100),tail)
    const current=await load(old),seat=current.events.find(v=>v.code===e).people.find(p=>p.mine)
    assert.equal(C.party(seat),total,tail)
    assert.equal(seat.arrival,arrival,tail);assert.equal(seat.departure,departure,tail);assert.equal(seat.memo,memo,tail)
    assert.equal(current.bills.find(b=>b.code===e).amount,total*10000,tail)
  }
  assert.match(await dm('old','到離 '+code+' 19:00-21:00'),/請輸入/)
})
