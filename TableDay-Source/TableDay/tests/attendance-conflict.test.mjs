import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import app from '../dist/site/worker.js'
import {openDatabase} from '../site/dev.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const C=tableDay()
const sqlite=await openDatabase().then(db=>{db.close();return true},()=>false)
const error='報名資料已在其他裝置更新，請重新開啟活動確認最新資料。'
const baseline=p=>({id:p.id,extra:p.extra||0,arrival:p.arrival||'',departure:p.departure||'',memo:p.memo||''})
const fixture={title:'合成雙分頁報名',date:C.plus(C.day(),3),start:'19:00',end:'23:00',cap:6,fee:10000,art:0,note:''}

test('same-member stale attendance edits are rejected atomically; current legacy/LINE-compatible edits remain supported',{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},async t=>{
 const DB=await openDatabase();t.after(()=>DB.close())
 const ADMIN_KEY='mock-owner-only-key-0123456789',env={DB,ADMIN_KEY},origin='https://attendance-conflict.test'
 const salt='0'.repeat(32),proof=n=>String(n).padStart(64,'a')
 const browser=()=>{
  const jar=new Map()
  return async(route,data)=>{
   const r=await app.fetch(new Request(origin+'/api/'+route,{method:'POST',headers:{origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},body:JSON.stringify(data)}),env)
   for(const line of r.headers.getSetCookie()){const [,k,v]=line.match(/^([^=]+)=([^;]*)/);v?jar.set(k,v):jar.delete(k)}
   return {status:r.status,data:await r.json()}
  }
 }
 const owner=browser(),a=browser(),b=browser(),other=browser()
 const req=(u,type,data={})=>u('club',{type,...data})
 const ok=async(u,type,data={})=>{const r=await req(u,type,data);assert.equal(r.status,200,JSON.stringify(r.data));return r.data}
 const load=u=>ok(u,'load')
 const no=async(u,type,data={},message)=>{const r=await req(u,type,data);assert.equal(r.status,400,JSON.stringify(r.data));if(message)assert.equal(r.data.error,message);return r.data}
 assert.equal((await owner('auth/owner',{key:ADMIN_KEY,username:'fixture-owner',salt,proof:proof(1)})).status,200)
 const {invite}=await load(owner)
 assert.equal((await a('auth/register',{invite,name:'合成玩家甲',username:'fixture-a',salt,proof:proof(2)})).status,200)
 assert.equal((await other('auth/register',{invite,name:'合成玩家乙',username:'fixture-other',salt,proof:proof(3)})).status,200)
 assert.equal((await b('auth/login',{username:'fixture-a',proof:proof(2)})).status,200)
 const code=(await ok(owner,'save',{event:fixture})).result
 await ok(a,'join',{code,extra:0})
 const mine=v=>v.events.find(e=>e.code===code).people.find(p=>p.mine)
 const read=async u=>baseline(mine(await load(u)))
 const attend=async(u,old,changes={})=>ok(u,'attend',{code,...old,...changes,attendanceBaseline:old})
 const tabA=await read(a),tabB=await read(b)
 assert.deepEqual(tabA,tabB)
 await attend(a,tabA,{extra:2,arrival:'20:00'})
 let before=await load(a);assert.equal(mine(before).extra,2);assert.equal(before.bills[0].amount,30000)
 await no(b,'attend',{code,...tabB,memo:'分頁 B 舊備註',attendanceBaseline:tabB},error)
 let after=await load(a);assert.deepEqual(mine(after),mine(before));assert.deepEqual(after.bills,before.bills);assert.deepEqual(after.reports,before.reports)
 const fresh=await read(b);await attend(b,fresh,{memo:'重新確認後的備註'})
 const x=await read(a),y=await read(b)
 await attend(a,x,{memo:'新的備註'})
 await no(b,'attend',{code,...y,memo:'另一分頁過期備註',attendanceBaseline:y},error)
 assert.equal((await read(b)).memo,'新的備註')
 // Unrelated attendance, venue title and report changes do not lock this player's unchanged form.
 const unchanged=await read(b)
 await ok(other,'join',{code})
 await ok(owner,'save',{event:{...fixture,code,title:'改名但不影響報名'}})
 await attend(b,unchanged,{departure:'22:00'})
 // Two true simultaneous edits from the same baseline: exactly one writes.
 const concurrent=await read(a)
 const responses=await Promise.all([
  req(a,'attend',{code,...concurrent,memo:'A 先更新',attendanceBaseline:concurrent}),
  req(b,'attend',{code,...concurrent,memo:'B 先更新',attendanceBaseline:concurrent})
 ])
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,400])
 assert.equal(responses.find(r=>r.status===400).data.error,error)
 // Older clients and LINE actions without the optional form baseline retain their existing behavior.
 await ok(a,'attend',{code,extra:2,arrival:'20:00',departure:'22:00',memo:'相容舊版'})
 const paidBase=await read(b),bill=(await load(a)).bills[0]
 const claim=(await ok(a,'claim',{ref:bill.ref,amount:bill.amount,method:'現金'})).result
 await no(b,'attend',{code,...paidBase,extra:1,attendanceBaseline:paidBase})
 await attend(b,paidBase,{memo:'核銷不變僅更改備註'})
 await ok(owner,'review',{kind:'claim',id:claim,decision:'approved'})
 const approved=await read(b);await no(b,'attend',{code,...approved,extra:1,attendanceBaseline:approved})
 assert.equal((await load(a)).bills[0].paid,true)
 // A cancellation and new registration cannot be mistaken for the departed seat even if all other fields match.
 const code2=(await ok(owner,'save',{event:{...fixture,date:C.plus(fixture.date,1)}})).result
 await ok(a,'join',{code:code2})
 const old=baseline((await load(a)).events.find(e=>e.code===code2).people.find(p=>p.mine))
 await ok(a,'leave',{code:code2})
 await no(b,'attend',{code:code2,...old,memo:'過期',attendanceBaseline:old},error)
 await ok(a,'join',{code:code2})
 await no(b,'attend',{code:code2,...old,memo:'過期',attendanceBaseline:old},error)
})
