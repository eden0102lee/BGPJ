import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto,createHmac} from 'node:crypto'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const {default:app}=await import('../dist/site/worker.js')
const {tableDay}=await import('../dist/test-lib.mjs')
const {openDatabase}=await import('../site/dev.mjs')
const C=tableDay(),ADMIN_KEY='test-admin-key-0123456789abcdef',origin='https://club.example'
const sqlite=await openDatabase().then(d=>{d.close();return true},()=>false)
const site=(name,fn)=>test(name,{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},fn)
const proof=n=>String(n).padStart(64,'a'),salt='0'.repeat(32)

async function open(extra={}){
  const env={DB:await openDatabase(),ADMIN_KEY,...extra}
  const visitor=()=>{
    const jar=new Map()
    const send=async(path,{method='POST',body={},headers={}}={})=>{
      const res=await app.fetch(new Request(origin+path,{method,headers:{origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})}),env)
      for(const line of res.headers.getSetCookie()){const [,k,v]=line.match(/^([^=]+)=([^;]*)/);v?jar.set(k,v):jar.delete(k)}
      const text=await res.text()
      return {status:res.status,location:res.headers.get('location'),cookies:res.headers.getSetCookie(),data:text.startsWith('{')?JSON.parse(text):text}
    }
    return {jar,send,auth:(a,body)=>send('/api/auth/'+a,{body}),club:body=>send('/api/club',{body}),admin:body=>send('/api/admin',{body})}
  }
  const owner=visitor()
  assert.equal((await owner.auth('owner',{key:ADMIN_KEY,username:'boss',salt,proof:proof(1)})).status,200)
  const invite=(await owner.club({type:'load'})).data.invite
  const join=async(name,username,n=2)=>{const v=visitor(),r=await v.auth('register',{invite,name,username,salt,proof:proof(n)});assert.equal(r.status,200,JSON.stringify(r.data));return v}
  return {env,visitor,owner,invite,join}
}
const future=n=>C.plus(C.day(),n)
const event={title:'策略之夜',date:future(3),start:'19:00',end:'22:00',cap:4,fee:10000,art:0,note:''}

site('first setup needs the admin key, creates the tables and signs the owner in',async()=>{
  const env={DB:await openDatabase(),ADMIN_KEY}
  const call=(path,body)=>app.fetch(new Request(origin+path,{method:'POST',headers:{origin},body:JSON.stringify(body)}),env)
  assert.deepEqual(await (await call('/api/auth/status',{})).json(),{owner:false,setup:true,line:false})
  assert.equal((await call('/api/auth/owner',{key:'wrong',username:'boss',salt,proof:proof(1)})).status,401)
  const res=await call('/api/auth/owner',{key:ADMIN_KEY,username:'Boss',salt,proof:proof(1)})
  assert.equal(res.status,200)
  assert.match(res.headers.get('set-cookie'),/^__Host-tableday=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+; Secure$/)
  assert.equal((await env.DB.prepare('SELECT username FROM accounts').first()).username,'boss')
})
site('members register by invitation, sign in from another device and keep their bills',async()=>{
  const {visitor,owner,join}=await open(),amy=await join('小晴','amy')
  const code=(await owner.club({type:'save',event})).data.result
  await amy.club({type:'join',code,extra:1})
  const phone=visitor(),{salt:s,rounds}=(await phone.auth('salt',{username:'AMY'})).data
  assert.equal(s,salt);assert.equal(rounds,600000)
  assert.equal((await phone.auth('login',{username:'amy',proof:proof(9)})).status,401)
  assert.equal((await phone.auth('login',{username:'amy',proof:proof(2)})).status,200)
  const {data}=await phone.club({type:'load'})
  assert.equal(data.me.name,'小晴');assert.equal(data.bills[0].amount,20000);assert.equal(data.admin,false)
  assert.equal(data.account.username,'amy');assert.equal(data.invite,'')
  await phone.auth('logoutOthers')
  assert.equal((await amy.club({type:'load'})).status,401)
  await phone.auth('logout')
  assert.equal((await phone.club({type:'load'})).status,401)
})
site('registration rejects stale invitations, taken accounts and duplicate names without leaving traces',async()=>{
  const {env,visitor,owner,invite,join}=await open();await join('小晴','amy')
  const v=visitor(),reg=o=>v.auth('register',{invite,name:'阿凱',username:'kai',salt,proof:proof(3),...o})
  assert.equal((await reg({invite:'f'.repeat(32)})).status,403)
  assert.match((await reg({username:'Amy'})).data.error,/已有人使用/)
  assert.match((await reg({name:' 小 晴 '})).data.error,/同名/)
  assert.equal((await reg({username:'a b'})).status,400)
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM members').first()).n,1)
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM accounts').first()).n,2)
  await owner.club({type:'invite'})
  assert.equal((await reg({})).status,403)
})
site('no password, session token or reset token is stored in readable form',async()=>{
  const {env,owner,join}=await open(),amy=await join('小晴','amy'),id=(await amy.club({type:'load'})).data.me.id
  const {url}=(await owner.admin({type:'resetLink',id})).data,token=url.split('reset=')[1]
  const dump=JSON.stringify(await Promise.all(['accounts','sessions','tokens','audit','meta'].map(async t=>(await env.DB.prepare('SELECT * FROM '+t).all()).results)))
  for(const secret of [proof(1),proof(2),token,...amy.jar.values(),ADMIN_KEY])assert.equal(dump.includes(secret),false)
})
site('other sites, anonymous visitors and members cannot reach owner functions',async()=>{
  const {visitor,owner,join}=await open(),amy=await join('小晴','amy')
  assert.equal((await owner.send('/api/club',{body:{type:'load'},headers:{origin:'https://evil.example'}})).status,403)
  assert.equal((await visitor().admin({type:'load'})).status,401)
  for(const type of ['load','backup','audit','resetLink','suspend','restore'])assert.equal((await amy.admin({type})).status,403,type)
  for(const a of [{type:'role',id:'x',role:'super'},{type:'invite'},{type:'expense',date:C.day(),cat:0,label:'x',amount:1},{type:'bot',who:0,text:'活動'}])assert.equal((await amy.club(a)).status,400,a.type)
  assert.equal((await owner.club({type:'bot',who:0,text:'活動'})).status,400)
  const view=(await amy.club({type:'load'})).data
  assert.deepEqual([view.members,view.dues,view.claims,view.invite],[[],[],[],''])
})
site('two people racing for the last seat never overbook, and both changes to other records survive',async()=>{
  const {owner,join}=await open(),people=await Promise.all([join('甲','aaa'),join('乙','bbb'),join('丙','ccc'),join('丁','ddd')])
  const code=(await owner.club({type:'save',event:{...event,cap:2}})).data.result
  const results=await Promise.all(people.map(p=>p.club({type:'join',code})))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,200,400,400])
  assert.equal((await owner.club({type:'load'})).data.events[0].headcount,2)
})
site('a stale writer is rolled back completely and retried on fresh data',async()=>{
  const {env,owner}=await open()
  const batch=env.DB.batch;let once=true
  env.DB.batch=async list=>{
    if(once&&list[0].sql.startsWith('UPDATE ledger')){once=false;await env.DB.prepare('UPDATE ledger SET revision=revision+1').run()}
    return batch(list)
  }
  const r=await owner.club({type:'save',event})
  assert.equal(r.status,200);assert.equal(once,false)
  assert.equal((await env.DB.prepare('SELECT count(*) n FROM events').first()).n,1)
  assert.equal((await env.DB.prepare("SELECT count(*) n FROM audit WHERE action='儲存活動'").first()).n,1)
})
site('only changed rows are written, and an unchanged poll does not read the ledger',async()=>{
  const {env,owner}=await open()
  for(let i=1;i<=5;i++)await owner.club({type:'save',event:{...event,date:future(i)}})
  const seen=[],batch=env.DB.batch;env.DB.batch=async l=>{seen.push(...l.map(s=>s.sql));return batch(l)}
  await owner.club({type:'save',event:{...event,title:'改名',date:future(1),code:'101'}})
  assert.equal(seen.filter(q=>q.startsWith('INSERT INTO events')).length,1)
  assert.equal(seen.some(q=>/^DELETE FROM events|^INSERT INTO (members|orders)/.test(q)),false)
  const {stamp,events}=(await owner.club({type:'load'})).data
  assert.deepEqual(events.map(e=>e.code),['101','102','103','104','105'])
  seen.length=0
  assert.deepEqual((await owner.club({type:'load',stamp})).data,{unchanged:true})
  assert.equal(seen.length,0)
})
site('claims, approval and list order survive storage',async()=>{
  const {owner,join}=await open(),amy=await join('小晴','amy')
  for(const n of [1,2]){const code=(await owner.club({type:'save',event:{...event,date:future(n)}})).data.result;await amy.club({type:'join',code})}
  const bills=(await amy.club({type:'load'})).data.bills
  for(const b of bills)await amy.club({type:'claim',ref:b.ref,amount:b.amount,method:'轉帳',memo:b.date})
  const claims=(await owner.club({type:'load'})).data.claims
  assert.deepEqual(claims.map(c=>c.ref),bills.map(b=>b.ref).reverse())
  assert.equal((await amy.club({type:'approveClaims',ids:[claims[0].id]})).status,400)
  assert.equal((await owner.club({type:'approveClaims',ids:claims.map(c=>c.id)})).data.result,2)
  assert.equal((await amy.club({type:'load'})).data.bills.every(b=>b.paid),true)
  const log=(await owner.admin({type:'audit'})).data.rows
  assert.equal(log[0].action,'確認收款');assert.equal(log[0].target,'2 筆 · $200')
  assert.equal((await owner.admin({type:'audit',q:'小晴'})).data.rows.every(r=>r.name==='小晴'),true)
})
site('legacy diner ids are stable across read-only site loads and settle only their own member',async()=>{
  const {env,owner,join,visitor}=await open(),amy=await join('甲','amy'),ben=await join('乙','ben',3)
  const members=(await owner.club({type:'load'})).data.members
  const order={date:C.day(),shop:'舊帳測試',fees:[],items:[{name:'甲',label:'餐',qty:1,amount:11000},{name:'乙',label:'餐',qty:1,amount:22000}]}
  const saved=await owner.club({type:'manual',order})
  assert.equal(saved.status,200)
  const orderId=saved.data.result
  for(const name of ['甲','乙'])assert.equal((await owner.club({type:'linkFood',orderId,name,member:members.find(m=>m.name===name).id})).status,200)
  const first=(await amy.club({type:'load'})).data.bills[0]
  const claim=(await amy.club({type:'claim',ref:first.ref,amount:first.amount,method:'轉帳'})).data.result
  // Simulate an older database; separate read-only requests do not persist upgrades.
  const stored=JSON.parse((await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first()).data)
  for(const link of stored.links)delete link.id
  await env.DB.prepare('UPDATE orders SET data=? WHERE id=?').bind(JSON.stringify(stored),orderId).run()
  const oldClaim=JSON.parse((await env.DB.prepare('SELECT data FROM claims WHERE id=?').bind(claim).first()).data)
  oldClaim.ref=orderId
  await env.DB.prepare('UPDATE claims SET data=? WHERE id=?').bind(JSON.stringify(oldClaim),claim).run()
  const a=(await amy.club({type:'load'})).data.bills[0],b=(await ben.club({type:'load'})).data.bills[0]
  assert.ok(a.waiting&&!b.waiting);assert.notEqual(a.ref,b.ref)
  const phone=visitor()
  assert.equal((await phone.auth('login',{username:'ben',proof:proof(3)})).status,200)
  assert.equal((await phone.club({type:'load'})).data.bills[0].ref,b.ref)
  assert.equal((await owner.club({type:'approveClaims',ids:[claim]})).status,200)
  // The original reference from the read-only load remains valid after a transaction.
  const second=await phone.club({type:'claim',ref:b.ref,amount:b.amount,method:'現金'})
  assert.equal(second.status,200)
  assert.equal((await owner.club({type:'approveClaims',ids:[second.data.result]})).status,200)
  assert.deepEqual((await owner.club({type:'load'})).data.dues,[])
  const backup=(await owner.admin({type:'backup'})).data
  assert.deepEqual(backup.state.orders[0].paid,['甲','乙'])
  assert.ok(backup.state.claims.every(c=>c.state==='approved'))
})
site('invalid repeated diner mappings fail closed in restored and older site data',async()=>{
  const {env,owner,join}=await open(),amy=await join('甲','amy'),ben=await join('乙','ben',3)
  const aId=(await amy.club({type:'load'})).data.me.id,bId=(await ben.club({type:'load'})).data.me.id
  const order={date:C.day(),shop:'測試舊帳',fees:[],items:[{name:'小屋',label:'餐',qty:1,amount:12000}]}
  const orderId=(await owner.club({type:'manual',order})).data.result
  await owner.club({type:'linkFood',orderId,name:'小屋',member:aId})
  const first=(await amy.club({type:'load'})).data.bills[0]
  const claim=(await amy.club({type:'claim',ref:first.ref,amount:first.amount,method:'現金'})).data.result
  const backup=(await owner.admin({type:'backup'})).data
  const malformed=structuredClone(backup)
  malformed.state.orders[0].links.push({name:'小屋',member:bId})
  assert.equal((await owner.admin({type:'restore',backup:malformed})).status,400)
  assert.deepEqual((await owner.admin({type:'backup'})).data.state,backup.state)
  // Older data already in storage must also be protected, without reassigning it.
  await env.DB.prepare('UPDATE orders SET data=? WHERE id=?').bind(JSON.stringify(malformed.state.orders[0]),orderId).run()
  for(const member of [amy,ben]){
    const data=(await member.club({type:'load'})).data
    assert.equal(data.bills.length,1);assert.ok(data.bills[0].needsReview&&data.bills[0].waiting)
    assert.equal((await member.club({type:'claim',ref:data.bills[0].ref,amount:12000,method:'現金'})).status,400)
  }
  const ownerView=(await owner.club({type:'load'})).data
  assert.deepEqual(ownerView.dues,[]);assert.equal(ownerView.paymentRecords[0].state,'待人工核對')
  assert.equal((await owner.club({type:'approveClaims',ids:[claim]})).status,400)
  assert.equal((await owner.club({type:'review',kind:'claim',id:claim,decision:'rejected',reason:'需人工核對'})).status,200)
  assert.equal((await owner.club({type:'foodPaid',orderId,name:'小屋',on:true})).status,400)
  const unresolved=(await owner.admin({type:'backup'})).data.state.orders[0]
  assert.deepEqual(unresolved.links,malformed.state.orders[0].links);assert.deepEqual(unresolved.paid,[])
  // A deliberate relink by the owner is allowed once the pending claim is resolved.
  assert.equal((await owner.club({type:'linkFood',orderId,name:'小屋',member:bId})).status,200)
  assert.deepEqual((await amy.club({type:'load'})).data.bills,[])
  assert.equal((await ben.club({type:'load'})).data.bills[0].waiting,false)
})
site('old pending claims cannot silently settle a different equal-amount diner',async()=>{
  const {env,owner,join}=await open(),amy=await join('甲','amy')
  const member=(await amy.club({type:'load'})).data.me.id
  const names=['甲餐','乙餐'],order={date:C.day(),shop:'測試相同金額',fees:[],items:names.map(name=>({name,label:'餐',qty:1,amount:12000}))}
  const orderId=(await owner.club({type:'manual',order})).data.result
  for(const name of names)await owner.club({type:'linkFood',orderId,name,member})
  const first=(await amy.club({type:'load'})).data.bills.find(r=>r.diner==='甲餐')
  const claim=(await amy.club({type:'claim',ref:first.ref,amount:first.amount,method:'現金'})).data.result
  const stored=JSON.parse((await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first()).data)
  delete stored.links.find(l=>l.name==='乙餐').id
  await env.DB.prepare('UPDATE orders SET data=? WHERE id=?').bind(JSON.stringify(stored),orderId).run()
  const pending=JSON.parse((await env.DB.prepare('SELECT data FROM claims WHERE id=?').bind(claim).first()).data)
  pending.ref=orderId
  for(const title of [pending.title,undefined]){
    const old={...pending,title}
    await env.DB.prepare('UPDATE claims SET data=? WHERE id=?').bind(JSON.stringify(old),claim).run()
    const view=(await amy.club({type:'load'})).data
    assert.ok(view.bills.every(r=>r.needsReview&&r.waiting));assert.equal(view.reminder,null)
    assert.deepEqual((await owner.club({type:'load'})).data.dues,[])
    assert.equal((await owner.club({type:'approveClaims',ids:[claim]})).status,400)
    for(const r of view.bills)assert.equal((await amy.club({type:'claim',ref:r.ref,amount:r.amount,method:'現金'})).status,400)
    const saved=(await owner.admin({type:'backup'})).data.state
    assert.deepEqual(saved.orders[0].paid,[]);assert.deepEqual(saved.orders[0].links,stored.links)
    assert.equal(saved.claims.find(c=>c.id===claim).state,'pending')
  }
  assert.equal((await owner.club({type:'review',kind:'claim',id:claim,decision:'rejected',reason:'請重新確認'})).status,200)
  const rows=(await amy.club({type:'load'})).data.bills
  assert.equal(rows.length,2);assert.ok(rows.every(r=>!r.waiting&&!r.needsReview))
  const correct=await amy.club({type:'claim',ref:rows.find(r=>r.diner==='甲餐').ref,amount:12000,method:'現金'})
  assert.equal(correct.status,200)
  assert.equal((await owner.club({type:'approveClaims',ids:[correct.data.result]})).status,200)
  assert.deepEqual((await owner.admin({type:'backup'})).data.state.orders[0].paid,['甲餐'])
})
site('login links are single use, activate existing members and sign out old devices',async()=>{
  const {visitor,owner}=await open()
  const {id,url}=(await owner.admin({type:'addMember',name:'阿凱'})).data,token=url.split('#reset=')[1],v=visitor()
  assert.deepEqual((await v.auth('link',{token})).data,{name:'阿凱',username:''})
  assert.equal((await v.auth('reset',{token,username:'kai',salt,proof:proof(4)})).status,200)
  assert.equal((await v.club({type:'load'})).data.me.id,id)
  assert.equal((await visitor().auth('reset',{token,username:'other',salt,proof:proof(5)})).status,403)
  const again=(await owner.admin({type:'resetLink',id})).data.url.split('=')[1],w=visitor()
  assert.equal((await w.auth('reset',{token:again,username:'hacked',salt,proof:proof(6)})).status,200)
  assert.equal((await w.club({type:'load'})).data.account.username,'kai')
  assert.equal((await v.club({type:'load'})).status,401)
})
site('changing a password needs the current one and ends other sessions',async()=>{
  const {visitor,join}=await open(),amy=await join('小晴','amy'),other=visitor()
  await other.auth('login',{username:'amy',proof:proof(2)})
  assert.equal((await amy.auth('password',{current:proof(8),salt,proof:proof(3)})).status,403)
  assert.equal((await amy.auth('password',{salt,proof:proof(3)})).status,403)
  assert.equal((await amy.auth('password',{current:proof(2),salt,proof:proof(3)})).status,200)
  assert.equal((await amy.club({type:'load'})).status,200)
  assert.equal((await other.club({type:'load'})).status,401)
})
site('suspension ends access at once and can be lifted',async()=>{
  const {visitor,owner,join}=await open(),amy=await join('小晴','amy'),id=(await amy.club({type:'load'})).data.me.id
  await owner.admin({type:'suspend',id,on:true})
  assert.equal((await amy.club({type:'load'})).status,401)
  assert.equal((await visitor().auth('login',{username:'amy',proof:proof(2)})).status,403)
  await owner.admin({type:'suspend',id,on:false})
  assert.equal((await visitor().auth('login',{username:'amy',proof:proof(2)})).status,200)
})
site('guessing is limited, and unknown accounts look the same as real ones',async()=>{
  const {visitor,join}=await open();await join('小晴','amy')
  const v=visitor(),a=(await v.auth('salt',{username:'ghost'})).data,b=(await v.auth('salt',{username:'ghost'})).data
  assert.deepEqual(a,b);assert.match(a.salt,/^[a-f0-9]{32}$/)
  const tries=[];for(let i=0;i<9;i++)tries.push((await v.auth('login',{username:'amy',proof:proof(7)})).status)
  assert.deepEqual(tries,[...Array(8).fill(401),429])
  assert.equal((await v.auth('login',{username:'amy',proof:proof(2)})).status,429)
  assert.equal((await v.auth('login',{username:'ghost',proof:proof(2)})).data.error,'帳號或密碼不正確。')
})
site('backup restores into an empty site and members reclaim their accounts',async()=>{
  const a=await open(),amy=await a.join('小晴','amy'),code=(await a.owner.club({type:'save',event})).data.result
  await amy.club({type:'join',code})
  const backup=(await a.owner.admin({type:'backup'})).data
  assert.equal(JSON.stringify(backup).includes(proof(2)),false);assert.equal(backup.state.seen,undefined)
  const b=await open()
  assert.deepEqual((await b.owner.admin({type:'restore',backup})).data,{members:1,events:1,orders:0})
  const view=(await b.owner.club({type:'load'})).data
  assert.equal(view.invite,b.invite);assert.equal(view.events[0].people[0].name,'小晴')
  const token=(await b.owner.admin({type:'resetLink',id:view.members[0].id})).data.url.split('=')[1],v=b.visitor()
  await v.auth('reset',{token,username:'amy',salt,proof:proof(3)})
  assert.equal((await v.club({type:'load'})).data.bills.length,1)
  // The older single-file ledger is accepted too.
  assert.equal((await b.owner.admin({type:'restore',backup:{revision:4,data:JSON.stringify(backup.state)}})).status,200)
})
site('bad or demo backups change nothing',async()=>{
  const {owner}=await open();await owner.club({type:'save',event})
  const good=(await owner.admin({type:'backup'})).data
  const broken=structuredClone(good);broken.state.events.push(structuredClone(broken.state.events[0]))
  const script=structuredClone(good);script.state.expenses=[{id:'"><script>',date:C.day(),cat:0,label:'x',amount:1}]
  for(const backup of [null,{},{events:[],orders:[]},broken,script,C.demo()])assert.equal((await owner.admin({type:'restore',backup})).status,400)
  assert.equal((await owner.club({type:'load'})).data.events.length,1)
})
const sub='U'+'a'.repeat(32)
const lineEnv={LINE_LOGIN_CHANNEL_ID:'777',LINE_LOGIN_CHANNEL_SECRET:'login-secret',LINE_CHANNEL_SECRET:'chat-secret',LINE_CHANNEL_ACCESS_TOKEN:'chat-token'}
function fakeLine(env,lineSub=sub){
  const sent=[];let nonce=''
  env.lineFetch=async(url,o)=>{
    if(url.endsWith('/token'))return Response.json({id_token:'t'})
    if(url.endsWith('/verify'))return Response.json({iss:'https://access.line.me',aud:'777',sub:lineSub,name:'LINE 小晴',nonce:nonce||o.body.get('nonce'),exp:Date.now()/1000+60})
    if(url.includes('/profile/'))return Response.json({userId:lineSub,displayName:'LINE 小晴'})
    sent.push(JSON.parse(o.body).messages[0].text);return Response.json({})
  }
  return {sent,forge:v=>nonce=v}
}
async function viaLine(v,body={}){
  const {url}=(await v.auth('line',body)).data,state=new URL(url).searchParams.get('state')
  return v.send('/api/auth/line/callback?code=x&state='+state,{method:'GET'})
}
const said=r=>decodeURIComponent(r.location||'')
async function whisper(env,text,id){
  const body=JSON.stringify({events:[{type:'message',replyToken:'r',webhookEventId:id,source:{type:'user',userId:sub},message:{type:'text',id,text}}]})
  return app.fetch(new Request(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':createHmac('sha256','chat-secret').update(body).digest('base64')},body}),env)
}
site('LINE sign-in joins by invitation only and rejects forged or stale callbacks',async()=>{
  const {env,visitor,invite}=await open(lineEnv),line=fakeLine(env)
  assert.match(said(await viaLine(visitor())),/尚未加入/)
  const v=visitor();assert.equal((await viaLine(v,{invite,event:'101'})).location,'/#event=101')
  assert.equal((await v.club({type:'load'})).data.me.kind,'line')
  assert.equal((await viaLine(visitor())).location,'/')
  assert.match(said(await visitor().send('/api/auth/line/callback?code=x&state=nope',{method:'GET'})),/逾時/)
  line.forge('other');assert.match(said(await viaLine(visitor())),/無法驗證/)
})
site('linking LINE keeps the member, shares private chat, and can be undone',async()=>{
  const {env,owner,join,visitor}=await open(lineEnv),{sent}=fakeLine(env),amy=await join('小晴','amy'),before=(await amy.club({type:'load'})).data.me.id
  const code=(await owner.club({type:'save',event})).data.result;await amy.club({type:'join',code})
  assert.match(said(await viaLine(amy,{bind:true})),/已連結 LINE/)
  let view=(await amy.club({type:'load'})).data
  assert.deepEqual([view.me.id,view.me.kind,view.bills.length],[before,'line',1])
  assert.equal((await whisper(env,'帳單','e1')).status,200);assert.match(sent.at(-1),/\$100/)
  await whisper(env,'同行 '+code+' +1','e2');await whisper(env,'同行 '+code+' +1','e2')
  assert.equal(sent.length,2);assert.equal((await amy.club({type:'load'})).data.bills[0].amount,20000)
  assert.equal((await owner.admin({type:'audit',q:'LINE 私訊'})).data.rows.length,1)
  await owner.admin({type:'suspend',id:before,on:true});await whisper(env,'帳單','e3');assert.equal(sent.length,2)
  assert.match(said(await viaLine(visitor())),/停用/)
  await owner.admin({type:'suspend',id:before,on:false})
  await amy.auth('login',{username:'amy',proof:proof(2)})
  assert.equal((await amy.auth('unlinkLine')).status,200)
  view=(await amy.club({type:'load'})).data;assert.deepEqual([view.me.id,view.me.kind,view.bills.length],[before,'web',1])
})
// LINE pushes must only be initiated by an explicitly enabled owner action. All HTTP calls are mocked.
async function owingLine(extra={}){
  const f=await open({...lineEnv,LINE_PUSH_ENABLED:'true',...extra}),{env,owner,join}=f
  fakeLine(env)
  const amy=await join('小晴','amy'),other=await join('阿凱','kai',3)
  const id=(await amy.club({type:'load'})).data.me.id,otherId=(await other.club({type:'load'})).data.me.id
  assert.match(said(await viaLine(amy,{bind:true})),/已連結 LINE/)
  for(let n=1;n<=3;n++){
    const code=(await owner.club({type:'save',event:{...event,date:future(n),title:['待付活動','待審活動','已付活動'][n-1]}})).data.result
    assert.equal((await amy.club({type:'join',code,extra:n===2?1:0})).status,200)
    if(n===1)assert.equal((await other.club({type:'join',code})).status,200)
  }
  const orderId=(await owner.club({type:'manual',order:{shop:'便當店',date:C.day(),clock:'12:00',items:[
    {name:'小晴餐點',label:'便當',qty:1,amount:14500},{name:'其他人',label:'湯',qty:1,amount:5000}],fees:[]}})).data.result
  assert.equal((await owner.club({type:'linkFood',orderId,name:'小晴餐點',member:id})).status,200)
  const bills=(await amy.club({type:'load'})).data.bills,waiting=bills.find(b=>b.title==='待審活動'),paid=bills.find(b=>b.title==='已付活動')
  assert.equal((await amy.club({type:'claim',ref:waiting.ref,amount:waiting.amount,method:'轉帳'})).status,200)
  assert.equal((await owner.club({type:'pay',code:paid.code,person:paid.ref,state:'paid'})).status,200)
  const calls=[]
  const mock=fn=>{env.lineFetch=async(url,options)=>{
    assert.equal(url,'https://api.line.me/v2/bot/message/push')
    const req=JSON.parse(options.body),key=options.headers['X-Line-Retry-Key']
    assert.equal(options.headers.Authorization,'Bearer chat-token')
    assert.match(key,/^[a-f0-9-]{36}$/)
    calls.push({req,key})
    return fn?.(req,key)||Response.json({})
  }}
  mock()
  return {...f,amy,other,id,otherId,calls,mock,send:member=>owner.admin({type:'lineReminder',id:member||id})}
}
site('owner-only LINE push merges eligible dues, never includes other or paid or pending bills, and provides a private login entry',async()=>{
  const {owner,visitor,amy,other,id,otherId,calls,send}=await owingLine()
  assert.equal((await amy.admin({type:'lineReminder',id})).status,403)
  assert.equal((await visitor().admin({type:'lineReminder',id})).status,401)
  assert.equal((await owner.send('/api/admin',{body:{type:'lineReminder',id},headers:{origin:'https://evil.example'}})).status,403)
  assert.equal((await send(otherId)).data.status,'skipped')
  assert.equal(calls.length,0)
  assert.equal((await send()).data.status,'accepted')
  assert.equal(calls.length,1)
  const {req}=calls[0],msg=req.messages[0]
  assert.equal(req.to,sub);assert.equal(req.messages.length,1)
  assert.match(msg.text,/待付活動.*\$100/);assert.match(msg.text,/外送費.*便當店.*\$145/)
  assert.match(msg.text,/合計應付 \$245/)
  assert.doesNotMatch(msg.text,/待審活動|已付活動|其他人|阿凱/)
  assert.equal(msg.quickReply.items[0].action.uri,origin+'/#page=5')
  assert.equal((await amy.club({type:'load'})).data.reminder.total,24500)
  assert.equal((await other.club({type:'load'})).data.reminder,null)
  assert.equal((await owner.admin({type:'audit',q:'LINE 未繳提醒'})).data.rows.length,1)
  assert.equal((await send()).data.status,'skipped');assert.equal(calls.length,1)
})
site('LINE push is opt-in and excludes suspended, absent and fully settled members',async()=>{
  const {env,owner,amy,id,calls,send}=await owingLine({LINE_PUSH_ENABLED:'false'})
  assert.equal((await owner.admin({type:'load'})).data.system.linePush,false)
  assert.equal((await send()).status,503);assert.equal(calls.length,0)
  env.LINE_PUSH_ENABLED='true'
  // A usable claim link needs both LINE Login and Messaging API; chat-only credentials must not allow push.
  for(const field of ['LINE_LOGIN_CHANNEL_ID','LINE_LOGIN_CHANNEL_SECRET','LINE_CHANNEL_SECRET','LINE_CHANNEL_ACCESS_TOKEN']){
    const configured=env[field];env[field]=''
    assert.equal((await owner.admin({type:'load'})).data.system.linePush,false)
    assert.equal((await send()).status,503);assert.equal(calls.length,0)
    env[field]=configured
  }
  assert.equal((await owner.admin({type:'load'})).data.system.linePush,true)
  assert.equal((await send('missing')).data.status,'skipped')
  assert.equal((await owner.admin({type:'suspend',id,on:true})).status,200)
  assert.equal((await send()).data.reason,'會員已停用')
  await owner.admin({type:'suspend',id,on:false})
  assert.equal((await amy.auth('login',{username:'amy',proof:proof(2)})).status,200)
  // The original web reminder remains available even if LINE is inactive.
  assert.equal((await owner.club({type:'remind',members:[id]})).status,200)
  const open=(await amy.club({type:'load'})).data.bills.filter(b=>!b.paid&&!b.waiting)
  assert.equal((await amy.club({type:'claimMany',items:open.map(b=>({ref:b.ref,amount:b.amount})),method:'轉帳'})).status,200)
  assert.equal((await send()).data.reason,'沒有待付款項');assert.equal(calls.length,0)
})
site('concurrent sends reserve once; timeout retry keeps the original LINE retry key and accepts only a proven 409',async()=>{
  const {env,send,calls,mock}=await owingLine()
  let release
  mock(()=>new Promise(resolve=>{release=resolve}))
  const first=send()
  while(!release)await new Promise(resolve=>setTimeout(resolve,1))
  assert.equal((await send()).data.status,'skipped');assert.equal(calls.length,1)
  release(new Response(null,{status:500}))
  assert.equal((await first).data.status,'retry')
  assert.equal((await send()).data.status,'skipped')
  await env.DB.prepare('UPDATE line_reminder_deliveries SET attempted=attempted-61000').run()
  mock(()=>new Response(null,{status:409}))
  assert.equal((await send()).data.status,'retry')
  assert.deepEqual(calls[0],calls[1])
  await env.DB.prepare('UPDATE line_reminder_deliveries SET attempted=attempted-61000').run()
  mock(()=>new Response(null,{status:409,headers:{'x-line-accepted-request-id':'previous'}}))
  assert.equal((await send()).data.status,'accepted')
  assert.equal(calls.length,3)
  assert.deepEqual(calls[0],calls[2])
  assert.equal((await send()).data.status,'skipped')
})
site('changed bills are not retried with an old key; a known permanent rejection does not retry',async()=>{
  const {env,amy,send,calls,mock}=await owingLine()
  mock(()=>{throw Error('simulated network timeout')})
  assert.equal((await send()).data.status,'retry')
  await env.DB.prepare('UPDATE line_reminder_deliveries SET attempted=attempted-61000').run()
  const b=(await amy.club({type:'load'})).data.bills.find(b=>b.title==='待付活動')
  await amy.club({type:'claim',ref:b.ref,amount:b.amount,method:'轉帳'})
  assert.match((await send()).data.reason,/帳款已變動/);assert.equal(calls.length,1)
  // A new reminder window uses a new key; no automatic retry of a 401.
  await env.DB.prepare('UPDATE line_reminder_deliveries SET started=started-86401000,attempted=attempted-86401000').run()
  mock(()=>new Response(null,{status:401}))
  assert.equal((await send()).data.status,'rejected');assert.notEqual(calls[0].key,calls[1].key)
  await env.DB.prepare('UPDATE line_reminder_deliveries SET attempted=attempted-61000').run()
  assert.equal((await send()).data.status,'skipped');assert.equal(calls.length,2)
})
site('reminder limit is stable across a member unlinking and binding a different LINE account',async()=>{
  const {env,amy,id,send,calls,mock}=await owingLine()
  assert.equal((await send()).data.status,'accepted')
  assert.equal((await amy.auth('unlinkLine')).status,200)
  const newSub='U'+'b'.repeat(32)
  fakeLine(env,newSub)
  assert.match(said(await viaLine(amy,{bind:true})),/已連結 LINE/)
  assert.equal((await amy.club({type:'load'})).data.me.id,id)
  mock()
  assert.equal((await send()).data.reason,'24 小時內已提醒')
  assert.equal(calls.length,1)
  await env.DB.prepare('UPDATE line_reminder_deliveries SET started=started-86401000,attempted=attempted-86401000').run()
  assert.equal((await send()).data.status,'accepted')
  assert.equal(calls.length,2);assert.equal(calls[1].req.to,newSub)
})
site('a LINE recipient moved to another member cannot reuse a prior ambiguous retry key even when bill text matches',async()=>{
  const {env,amy,other,otherId,send,calls,mock}=await owingLine()
  const food=(await amy.club({type:'load'})).data.bills.find(b=>b.kind==='外送費')
  assert.equal((await amy.club({type:'claim',ref:food.ref,amount:food.amount,method:'轉帳'})).status,200)
  mock(()=>{throw Error('simulated ambiguous failure')})
  assert.equal((await send()).data.status,'retry')
  assert.match(calls[0].req.messages[0].text,/合計應付 \$100/)
  assert.equal((await amy.auth('unlinkLine')).status,200)
  fakeLine(env)
  assert.match(said(await viaLine(other,{bind:true})),/已連結 LINE/)
  assert.equal((await other.club({type:'load'})).data.me.id,otherId)
  await env.DB.prepare('UPDATE line_reminder_deliveries SET attempted=attempted-61000').run()
  mock()
  assert.match((await send(otherId)).data.reason,/LINE 綁定已變動/)
  assert.equal(calls.length,1)
})
site('an older deployed schema migrates additively and ledger restore cannot reset the push limit',async()=>{
  const {env,owner,send,calls}=await owingLine()
  await env.DB.prepare('DROP TABLE line_reminder_deliveries').run()
  assert.equal((await send()).data.status,'accepted')
  const backup=(await owner.admin({type:'backup'})).data
  assert.equal(JSON.stringify(backup).includes(calls[0].key),false)
  assert.equal((await owner.admin({type:'restore',backup})).status,200)
  assert.equal((await send()).data.reason,'24 小時內已提醒')
  assert.equal(calls.length,1)
})
site('LINE login from receipt and reminder links restores only whitelisted pages after authentication',async()=>{
  const {env,visitor,invite}=await open(lineEnv);fakeLine(env)
  assert.equal((await viaLine(visitor(),{invite,page:5})).location,'/#page=5')
  assert.equal((await viaLine(visitor(),{page:5})).location,'/#page=5')
  assert.equal((await viaLine(visitor(),{page:3})).location,'/#page=3')
  assert.equal((await viaLine(visitor(),{page:9})).location,'/')
  assert.equal((await viaLine(visitor(),{page:'3'})).location,'/')
  for(const page of [3,5,9]){
    const v=visitor(),{url}=(await v.auth('line',{page})).data,state=new URL(url).searchParams.get('state')
    const cancelled=await v.send('/api/auth/line/callback?error=access_denied&state='+state,{method:'GET'})
    assert.match(said(cancelled),/已取消 LINE 授權/)
    if([3,5].includes(page))assert.match(said(cancelled),new RegExp('&page='+page+'$'))
    else assert.doesNotMatch(said(cancelled),/&page=/)
  }
})
site('hosted LINE help and file replies direct members to the website, with no receipt download or posting',async()=>{
  const {env,visitor,invite,owner}=await open(lineEnv),line=fakeLine(env)
  await viaLine(visitor(),{invite})
  const mock=env.lineFetch,downloads=[]
  env.lineFetch=async(u,o)=>{
    if(u.endsWith('/content')){downloads.push(u);throw Error('Hosted LINE must not download attachments')}
    return mock(u,o)
  }
  const before=(await owner.club({type:'load'})).data.orders
  assert.equal((await whisper(env,'說明','help')).status,200)
  assert.match(line.sent.at(-1),/外送分帳.*5 MB/)
  assert.ok(line.sent.at(-1).includes(origin+'/#page=3'))
  assert.doesNotMatch(line.sent.at(-1),/傳送 Uber Eats PDF 建立分帳/)
  async function file(name,size,id,source={type:'user',userId:sub}){
    const body=JSON.stringify({events:[{type:'message',replyToken:'r',webhookEventId:id,source,message:{type:'file',id,fileName:name,fileSize:size}}]})
    return app.fetch(new Request(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':createHmac('sha256','chat-secret').update(body).digest('base64')},body}),env)
  }
  for(const [name,size,id] of [['receipt.pdf',500,'file1'],['receipt.jpg',500,'file2'],['large.pdf',6*1024*1024,'file3']]){
    assert.equal((await file(name,size,id)).status,200)
    assert.match(line.sent.at(-1),/未入帳.*外送分帳/)
    assert.match(line.sent.at(-1),/LINE 私訊不支援直接匯入/)
    assert.ok(line.sent.at(-1).includes(origin+'/#page=3'))
  }
  const count=line.sent.length
  await file('group.pdf',500,'group',{type:'group',groupId:'g',userId:sub})
  assert.equal(line.sent.length,count)
  await file('unlinked.pdf',500,'unknown',{type:'user',userId:'U'+'b'.repeat(32)})
  assert.match(line.sent.at(-1),/邀請指令/)
  assert.equal(downloads.length,0)
  assert.deepEqual((await owner.club({type:'load'})).data.orders,before)
})
site('an already registered LINE is never merged into another member',async()=>{
  const {env,visitor,invite,join}=await open(lineEnv);fakeLine(env)
  await viaLine(visitor(),{invite});const amy=await join('小晴','amy')
  assert.match(said(await viaLine(amy,{bind:true})),/不會自動合併/)
  assert.equal((await amy.club({type:'load'})).data.me.kind,'web')
})
site('a new LINE friend can join by private message, unsigned webhooks are refused',async()=>{
  const {env,invite,owner}=await open(lineEnv),{sent}=fakeLine(env)
  await whisper(env,'活動','a1');assert.match(sent[0],/邀請/)
  await whisper(env,'加入 '+invite,'a2')
  assert.equal((await owner.club({type:'load'})).data.members[0].kind,'line')
  assert.equal((await app.fetch(new Request(origin+'/api/line/webhook',{method:'POST',body:'{}'}),env)).status,401)
})
site('settled history is stored away without changing reports, bills or backups, and can be reopened',async()=>{
  const {env,owner,join}=await open(),amy=await join('小晴','amy'),old=C.plus(C.day(),-150),month=old.slice(0,7)
  const seed=(await owner.admin({type:'backup'})).data,m=seed.state.members[0]
  const past=(code,date,paid)=>({...event,code,date,place:C.venue,closed:false,author:'owner',waitlist:[],people:[{id:C.uid(),user:m.user,name:m.name,paid,free:false,extra:0}]})
  const unpaid='101',paid='102'
  seed.state.events=[past(unpaid,C.plus(old,-1),false),past(paid,old,true)];seed.state.next=103
  await owner.admin({type:'restore',backup:seed})
  const before=(await owner.club({type:'load'})).data
  assert.deepEqual(before.events.map(e=>e.code),[unpaid,paid])
  const after=(await owner.club({type:'load'})).data
  assert.deepEqual(after.events.map(e=>e.code),[unpaid]);assert.deepEqual(after.closedMonths,[month])
  assert.deepEqual(after.reports[month],before.reports[month]);assert.deepEqual(after.dues,before.dues)
  const mine=(await amy.club({type:'history',month})).data
  assert.equal(mine.bills.length,1);assert.equal(mine.bills[0].paid,true);assert.deepEqual(mine.records,[])
  assert.equal((await owner.club({type:'history',month})).data.records.length,1)
  assert.match((await owner.club({type:'save',event:{...event,date:C.plus(old,1)}})).data.error,/已封存/)
  const backup=(await owner.admin({type:'backup'})).data
  assert.equal(backup.state.events.length,2);assert.equal(backup.state.closed,undefined)
  await owner.admin({type:'restore',backup});await owner.club({type:'load'})
  assert.deepEqual((await owner.club({type:'load'})).data.reports[month],before.reports[month])
  assert.equal((await owner.admin({type:'reopen',month})).status,200)
  const open_=(await owner.club({type:'load'})).data
  assert.equal(open_.events.length,2);assert.deepEqual(open_.reports[month],before.reports[month])
  assert.equal((await owner.club({type:'load'})).data.events.length,2)
  assert.equal((await owner.club({type:'save',event:{...event,date:C.plus(old,1)}})).status,C.plus(old,1).slice(0,7)===month?200:400)
})

function kv(){
  const data=new Map()
  return {data,async get(k){return data.get(k)?.text??null},async put(k,text,o){data.set(k,{text,...o})},
    async list({prefix}){return {keys:[...data].filter(([k])=>k.startsWith(prefix)).map(([name,v])=>({name,metadata:v.metadata}))}}}
}
site('the schedule stores one backup a month that restores like a manual one',async()=>{
  const {env,owner,join}=await open({BACKUPS:kv()}),amy=await join('小晴','amy')
  const code=(await owner.club({type:'save',event})).data.result
  await amy.club({type:'join',code})
  await app.scheduled({},env)
  const month=C.day().slice(0,7),{list,on}=(await owner.admin({type:'savedBackups'})).data
  assert.equal(on,true);assert.deepEqual(list.map(b=>[b.month,b.members,b.events]),[[month,1,1]])
  const saved=(await owner.admin({type:'savedBackup',month})).data,manual=(await owner.admin({type:'backup'})).data
  assert.deepEqual(saved.state,manual.state);assert.equal(JSON.stringify(saved).includes(proof(2)),false)
  assert.ok(env.BACKUPS.data.get('monthly/'+month).expirationTtl>365*86400)
  // Later runs in the same month keep the first copy.
  await owner.club({type:'save',event:{...event,date:future(4)}});await app.scheduled({},env)
  assert.equal((await owner.admin({type:'savedBackup',month})).data.state.events.length,1)
  assert.equal((await owner.admin({type:'audit',q:'自動備份'})).data.rows.filter(r=>r.action==='自動備份').length,1)
  const b=await open()
  assert.deepEqual((await b.owner.admin({type:'restore',backup:saved})).data,{members:1,events:1,orders:0})
  for(const type of ['savedBackups','savedBackup'])assert.equal((await amy.admin({type,month})).status,403)
  assert.equal((await owner.admin({type:'savedBackup',month:'../x'})).status,400)
  assert.equal((await owner.admin({type:'savedBackup',month:'2001-01'})).status,404)
})
site('a failed backup is retried, and an empty site is skipped',async()=>{
  const empty={DB:await openDatabase(),BACKUPS:kv()}
  await app.scheduled({},empty);assert.equal(empty.BACKUPS.data.size,0)
  const store=kv(),{env,owner}=await open({BACKUPS:store}),put=store.put
  await owner.club({type:'save',event})
  store.put=async()=>{throw Error('KV down')}
  await assert.rejects(app.scheduled({},env),/KV down/)
  store.put=put;await app.scheduled({},env);assert.equal(store.data.size,1)
  await assert.rejects(app.scheduled({},{DB:env.DB}),/not configured/)
})
