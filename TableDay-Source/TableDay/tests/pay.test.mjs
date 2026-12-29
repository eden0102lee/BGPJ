import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {readFile} from 'node:fs/promises'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const {default:app}=await import('../dist/site/worker.js')
const {tableDay}=await import('../dist/test-lib.mjs')
const {openDatabase}=await import('../site/dev.mjs')
const C=tableDay(),ADMIN_KEY='test-admin-key-0123456789abcdef',origin='https://club.example'
const sqlite=await openDatabase().then(d=>{d.close();return true},()=>false)
const site=(name,fn)=>test(name,{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},fn)
const proof=n=>String(n).padStart(64,'a'),salt='0'.repeat(32)
const ENTRY='虛構測試：入場費請用現金交給現場值日，帳號 EXAMPLE-ENTRY'
const FOOD='虛構測試：外送代收請轉帳至 TEST-FOOD-000，勿使用真實帳號'

async function open(){
  const env={DB:await openDatabase(),ADMIN_KEY}
  const visitor=()=>{
    const jar=new Map()
    const send=async(path,{method='POST',body={},headers={}}={})=>{
      const res=await app.fetch(new Request(origin+path,{method,headers:{origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...headers},...(method==='POST'?{body:JSON.stringify(body)}:{})}),env)
      for(const line of res.headers.getSetCookie()){const [,k,v]=line.match(/^([^=]+)=([^;]*)/);v?jar.set(k,v):jar.delete(k)}
      const text=await res.text()
      return {status:res.status,headers:res.headers,data:text.startsWith('{')?JSON.parse(text):text}
    }
    return {jar,send,auth:(a,body)=>send('/api/auth/'+a,{body}),club:body=>send('/api/club',{body}),admin:body=>send('/api/admin',{body}),pay:body=>send('/api/pay',{body})}
  }
  const owner=visitor()
  assert.equal((await owner.auth('owner',{key:ADMIN_KEY,username:'boss',salt,proof:proof(1)})).status,200)
  const invite=(await owner.club({type:'load'})).data.invite
  const join=async(name,username,n=2)=>{const v=visitor(),r=await v.auth('register',{invite,name,username,salt,proof:proof(n)});assert.equal(r.status,200,JSON.stringify(r.data));return v}
  return {env,visitor,owner,invite,join}
}
const future=n=>C.plus(C.day(),n)
const event={title:'策略之夜',date:future(3),start:'19:00',end:'22:00',cap:6,fee:10000,art:0,note:''}
const guide=(purpose,extra={})=>({type:'savePayGuide',purpose,version:1,method:'轉帳',instructions:purpose==='entry'?ENTRY:FOOD,enabled:false,confirm:true,proof:proof(1),...extra})
async function snapshot(env){
  const tables=['members','events','orders','claims','ledger']
  return JSON.stringify(await Promise.all(tables.map(async t=>(await env.DB.prepare('SELECT * FROM '+t).all()).results)))
}
async function enableBoth(owner){
  for(const purpose of ['entry','food']){
    const current=(await owner.admin({type:'payGuides'})).data.guides.find(g=>g.purpose===purpose)
    assert.equal((await owner.admin(guide(purpose,{version:current.version}))).status,200)
    const saved=(await owner.admin({type:'payGuides'})).data.guides.find(g=>g.purpose===purpose)
    assert.equal((await owner.admin({type:'savePayGuide',purpose,version:saved.version,enabled:true,confirm:true,proof:proof(1)})).status,200)
  }
}

site('payment guides default off, stay out of loads and backups, and need owner re-auth',async()=>{
  const {env,visitor,owner,join}=await open(),amy=await join('小晴','amy')
  const listed=await owner.admin({type:'payGuides'})
  assert.equal(listed.status,200)
  assert.equal(listed.headers.get('cache-control'),'no-store')
  assert.deepEqual(listed.data.guides.map(g=>[g.purpose,g.enabled,g.method,g.instructions,g.confirmed]),[['entry',false,'','',false],['food',false,'','',false]])
  assert.equal((await visitor().admin({type:'payGuides'})).status,401)
  assert.equal((await amy.admin({type:'payGuides'})).status,403)
  assert.equal((await amy.admin(guide('entry'))).status,403)
  await owner.club({type:'role',id:(await amy.club({type:'load'})).data.me.id,role:'super'})
  assert.equal((await amy.admin(guide('entry'))).status,403)
  assert.equal((await owner.admin({...guide('entry'),proof:proof(9)})).status,403)
  assert.equal((await owner.admin({...guide('entry'),confirm:false})).status,400)
  assert.equal((await owner.admin({...guide('entry'),instructions:'請看 https://pay.example/x'})).status,400)
  const saved=await owner.admin(guide('entry'))
  assert.equal(saved.status,200);assert.equal(saved.data.guide.enabled,false);assert.equal(saved.data.guide.confirmed,true)
  assert.equal((await owner.admin({type:'savePayGuide',purpose:'entry',version:saved.data.guide.version,enabled:true,confirm:true})).status,403)
  const enabled=await owner.admin({type:'savePayGuide',purpose:'entry',version:saved.data.guide.version,enabled:true,confirm:true,proof:proof(1)})
  assert.equal(enabled.status,200);assert.equal(enabled.data.guide.enabled,true)
  assert.equal((await owner.admin({type:'savePayGuide',purpose:'entry',version:saved.data.guide.version,enabled:false,confirm:true})).status,409)
  const log=(await owner.admin({type:'audit',q:'收款指示'})).data.rows
  assert.ok(log.length>=2)
  assert.equal(JSON.stringify(log).includes(ENTRY),false)
  assert.match(log[0].target,/入場費 · v\d+ · 啟用/)
  const load=JSON.stringify((await amy.club({type:'load'})).data)+JSON.stringify((await owner.club({type:'load'})).data)+JSON.stringify((await owner.admin({type:'load'})).data)
  assert.equal(load.includes(ENTRY),false)
  const backup=(await owner.admin({type:'backup'})).data
  assert.equal(JSON.stringify(backup).includes(ENTRY),false)
  const disabled=await owner.admin({type:'savePayGuide',purpose:'entry',version:enabled.data.guide.version,enabled:false,confirm:true})
  assert.equal(disabled.status,200);assert.equal(disabled.data.guide.enabled,false)
})

site('members see split unpaid bills and current instructions without changing the ledger',async()=>{
  const {env,owner,join}=await open(),amy=await join('小晴','amy'),ben=await join('阿凱','kai',3)
  await enableBoth(owner)
  const code=(await owner.club({type:'save',event})).data.result
  await amy.club({type:'join',code,extra:1})
  const orderId=(await owner.club({type:'manual',order:{date:C.day(),shop:'虛構便當',fees:[],items:[{name:'小晴',label:'餐',qty:1,amount:14500}]}})).data.result
  const amyId=(await amy.club({type:'load'})).data.me.id
  await owner.club({type:'linkFood',orderId,name:'小晴',member:amyId})
  const bills=(await amy.club({type:'load'})).data.bills
  const entry=bills.find(b=>b.kind==='入場費'),food=bills.find(b=>b.kind==='外送費')
  assert.equal(entry.amount,20000);assert.equal(food.amount,14500)
  const before=await snapshot(env)
  const preview=await amy.pay({type:'preview',refs:[entry.ref,food.ref]})
  assert.equal(preview.status,200)
  assert.equal(preview.headers.get('cache-control'),'no-store')
  assert.deepEqual(preview.data.groups.map(g=>[g.purpose,g.total,g.guide.method,g.rows.length]),[['entry',20000,'轉帳',1],['food',14500,'轉帳',1]])
  assert.equal(preview.data.groups[0].guide.instructions,ENTRY)
  assert.equal(preview.data.groups[1].guide.instructions,FOOD)
  assert.equal(await snapshot(env),before)
  const onlyFood=await amy.pay({type:'preview',refs:[food.ref]})
  assert.deepEqual(onlyFood.data.groups.map(g=>g.purpose),['food'])
  const latest=(await owner.admin({type:'payGuides'})).data.guides.find(g=>g.purpose==='food')
  await owner.admin({type:'savePayGuide',purpose:'food',version:latest.version,method:'現金',instructions:FOOD+' · 改現金',enabled:true,confirm:true,proof:proof(1)})
  assert.equal((await amy.pay({type:'preview',refs:[food.ref]})).data.groups[0].guide.method,'現金')
  const benBill=(await ben.club({type:'load'})).data.bills
  assert.equal(benBill.length,0)
  assert.equal((await amy.pay({type:'preview',refs:[entry.ref,entry.ref]})).status,400)
  assert.equal((await amy.pay({type:'preview',refs:['deadbeef']})).status,400)
  await ben.club({type:'join',code})
  const stolen=(await ben.club({type:'load'})).data.bills[0]
  assert.equal((await amy.pay({type:'preview',refs:[stolen.ref]})).status,400)
  assert.equal((await owner.pay({type:'preview',refs:[entry.ref]})).status,403)
  const claim=await amy.club({type:'claim',ref:entry.ref,amount:entry.amount,method:'轉帳'})
  assert.equal(claim.status,200)
  assert.equal((await amy.pay({type:'preview',refs:[entry.ref]})).status,400)
  await owner.club({type:'approveClaims',ids:[claim.data.result]})
  assert.equal((await amy.pay({type:'preview',refs:[entry.ref]})).status,400)
  assert.equal((await amy.club({type:'claim',ref:food.ref,amount:food.amount,method:'現金'})).status,200)
})

site('paid, pending, cancelled, review and foreign bills stay out of the payment panel',async()=>{
  const {env,owner,join,visitor}=await open(),amy=await join('小晴','amy'),ben=await join('阿凱','kai',3)
  const code=(await owner.club({type:'save',event:{...event,title:'取消場'}})).data.result
  await amy.club({type:'join',code})
  const cancelled=(await amy.club({type:'load'})).data.bills[0]
  await owner.club({type:'cancelEvent',code})
  assert.equal((await amy.pay({type:'preview',refs:[cancelled.ref]})).status,400)
  const live=(await owner.club({type:'save',event:{...event,title:'待審場',date:future(4)}})).data.result
  await amy.club({type:'join',code:live})
  const pending=(await amy.club({type:'load'})).data.bills[0]
  await amy.club({type:'claim',ref:pending.ref,amount:pending.amount,method:'現金'})
  assert.equal((await amy.pay({type:'preview',refs:[pending.ref]})).status,400)
  const amyId=(await amy.club({type:'load'})).data.me.id
  const orderId=(await owner.club({type:'manual',order:{date:C.day(),shop:'虛構舊帳',fees:[],items:[{name:'甲餐',label:'餐',qty:1,amount:12000},{name:'乙餐',label:'餐',qty:1,amount:12000}]}})).data.result
  for(const name of ['甲餐','乙餐'])await owner.club({type:'linkFood',orderId,name,member:amyId})
  const stored=JSON.parse((await env.DB.prepare('SELECT data FROM orders WHERE id=?').bind(orderId).first()).data)
  for(const link of stored.links)delete link.id
  await env.DB.prepare('UPDATE orders SET data=? WHERE id=?').bind(JSON.stringify(stored),orderId).run()
  const review=(await amy.club({type:'load'})).data.bills.filter(b=>b.kind==='外送費')
  assert.equal(review.length,2);assert.equal(review[0].ref,review[1].ref)
  assert.equal((await amy.pay({type:'preview',refs:[review[0].ref]})).status,400)
  await owner.admin({type:'suspend',id:amyId,on:true})
  assert.equal((await amy.pay({type:'preview',refs:[pending.ref]})).status,401)
  assert.equal((await visitor().pay({type:'preview',refs:[pending.ref]})).status,401)
  await ben.club({type:'join',code:live})
  const other=(await ben.club({type:'load'})).data.bills[0]
  assert.equal((await amy.pay({type:'preview',refs:[other.ref]})).status,401)
})

site('restore disables guides until the owner reconfirms the destination',async()=>{
  const {owner,join}=await open(),amy=await join('小晴','amy')
  await enableBoth(owner)
  const code=(await owner.club({type:'save',event})).data.result
  await amy.club({type:'join',code})
  const ref=(await amy.club({type:'load'})).data.bills[0].ref
  assert.equal((await amy.pay({type:'preview',refs:[ref]})).data.groups[0].guide.enabled,true)
  const backup=(await owner.admin({type:'backup'})).data
  assert.equal(JSON.stringify(backup).includes(ENTRY)||JSON.stringify(backup).includes(FOOD),false)
  assert.equal((await owner.admin({type:'restore',backup})).status,200)
  const after=(await owner.admin({type:'payGuides'})).data.guides
  assert.deepEqual(after.map(g=>[g.enabled,g.confirmed,g.instructions]),[[false,false,ENTRY],[false,false,FOOD]])
  const token=(await owner.admin({type:'resetLink',id:(await owner.club({type:'load'})).data.members[0].id})).data.url.split('=')[1]
  await amy.auth('reset',{token,username:'amy',salt,proof:proof(4)})
  const again=(await amy.club({type:'load'})).data.bills[0]
  const hidden=await amy.pay({type:'preview',refs:[again.ref]})
  assert.equal(hidden.status,200);assert.equal(hidden.data.groups[0].guide.enabled,false);assert.equal(hidden.data.groups[0].guide.instructions,undefined)
  const current=after.find(g=>g.purpose==='entry')
  assert.equal((await owner.admin({type:'savePayGuide',purpose:'entry',version:current.version,enabled:true,confirm:true,proof:proof(1)})).status,400)
  assert.equal((await owner.admin({type:'savePayGuide',purpose:'entry',version:current.version,method:'轉帳',instructions:ENTRY,enabled:false,confirm:true,proof:proof(1)})).status,200)
  const ready=(await owner.admin({type:'payGuides'})).data.guides.find(g=>g.purpose==='entry')
  assert.equal(ready.confirmed,true)
  assert.equal((await owner.admin({type:'savePayGuide',purpose:'entry',version:ready.version,enabled:true,confirm:true,proof:proof(1)})).status,200)
  assert.equal((await amy.pay({type:'preview',refs:[again.ref]})).data.groups[0].guide.instructions,ENTRY)
  const log=(await owner.admin({type:'audit',q:'關閉收款指示'})).data.rows
  assert.equal(log[0].target,'入場費 · 外送代收 · 還原後停用')
  assert.equal(JSON.stringify(log).includes(ENTRY),false)
})

site('built pages keep payment instructions off static assets',async()=>{
  const files=await Promise.all(['../dist/site/public/app.js','../dist/site/public/admin.js','../dist/site/public/index.html','../dist/tableday.html'].map(p=>readFile(new URL(p,import.meta.url),'utf8')))
  for(const text of files){
    assert.equal(text.includes(ENTRY),false)
    assert.equal(text.includes('TEST-FOOD-000'),false)
  }
  assert.match(files[0],/\/api\/pay|post\('pay'/)
  assert.match(files[1],/payGuides/)
})
