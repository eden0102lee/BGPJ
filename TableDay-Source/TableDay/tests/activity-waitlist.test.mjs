import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import siteWorker from '../dist/site/worker.js'
import {openDatabase} from '../site/dev.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const C=tableDay()
const sqlite=await openDatabase().then(db=>{db.close();return true},()=>false)
const sample={title:'活動候補測試',date:C.plus(C.day(),3),start:'19:00',end:'23:00',cap:3,fee:10000,art:0,note:''}

test('editing an event cannot strand a whole waitlisted group or invalidate its requested attendance time',()=>{
  const s=C.seedProfiles(C.fresh()),owner=a=>C.apply(s,a),member=(a,i)=>C.apply(s,a,'sim-'+i,false)
  const code=owner({type:'save',event:sample}),e=s.events[0]
  member({type:'join',code,extra:1},0)
  member({type:'waitlist',code,extra:2,arrival:'21:00',departure:'22:00'},1)
  const waitId=e.waitlist[0].id,original=structuredClone(e)
  assert.throws(()=>owner({type:'save',event:{...sample,code,cap:2}}),/候補.*人.*上限/)
  assert.deepEqual(e,original)
  assert.throws(()=>owner({type:'save',event:{...sample,code,end:'20:00'}}),/候補.*到離時間/)
  assert.deepEqual(e,original)
  assert.equal(owner({type:'save',event:{...sample,code,cap:4,start:'20:00'}}),code)
  assert.equal(e.waitlist[0].id,waitId)
  // Cancel the existing party; no auto-promotion or partial seating.
  member({type:'leave',code},0)
  assert.equal(C.seats(e),0);assert.equal(e.waitlist.length,1)
  owner({type:'waitApprove',code,person:waitId})
  assert.equal(C.seats(e),3);assert.equal(e.waitlist.length,0)
  assert.equal(e.people[0].arrival,'21:00')
  assert.equal(C.view(s,'sim-1',false).bills[0].amount,30000)
})

test('a waitlisted LINE player is offered waitlist status/cancellation, not a duplicate join, when seats free up',()=>{
  const s=C.seedProfiles(C.fresh()),owner=a=>C.apply(s,a),member=(a,i)=>C.apply(s,a,'sim-'+i,false)
  const code=owner({type:'save',event:sample})
  member({type:'join',code,extra:2},0)
  member({type:'waitlist',code,extra:1},1)
  member({type:'leave',code},0)
  assert.equal(C.status(s.events[0]),'報名中')
  const user='sim-1',actions=C.quick(s,user,false,'活動')
  assert.ok(!actions.some(([,act])=>act==='選擇人數 '+code))
  assert.ok(actions.some(([,act])=>act==='取消候補 '+code))
  const guidance=C.bot(s,'選擇人數 '+code,user)
  assert.match(guidance,/候補.*1.*2 人/)
  assert.match(guidance,/取消候補/)
  assert.doesNotMatch(guidance,/請選擇同行人數/)
  const direct=C.quick(s,user,false,'選擇人數 '+code)
  assert.ok(direct.some(([,act])=>act==='取消候補 '+code))
  assert.ok(!direct.some(([,act])=>act.startsWith('參加 '+code+' ')))
  assert.throws(()=>C.bot(s,'參加 '+code+' +1',user),/候補/)
  // User chooses explicitly to withdraw the waitlist before making a fresh registration.
  member({type:'leaveWaitlist',code},1)
  assert.ok(C.quick(s,user,false,'活動').some(([,act])=>act==='選擇人數 '+code))
})

function offline(){
  const src=fs.readFileSync('dist/tableday.html','utf8').match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes=new Map(),values=new Map(),querySelector=k=>{
    if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
    return nodes.get(k)
  }
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
  const ctx=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash:''},crypto:webcrypto,
    window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body')},
    localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
  vm.runInContext(src,ctx)
  return {run:v=>vm.runInContext(v,ctx),html:k=>querySelector(k).innerHTML}
}
const buttonIn=(html,action)=>html.match(new RegExp('<button[^>]*data-act="'+action+'"[^>]*>'))?.[0]||''
test('the activity detail disables waitlist approval only when the whole party cannot be promoted',()=>{
  const {run,html}=offline()
  run(`const qa=C.seedProfiles(C.fresh()),code=C.apply(qa,{type:'save',event:${JSON.stringify(sample)}})
    C.apply(qa,{type:'waitlist',code,extra:1},'sim-1',false)
    const qe=qa.events[0],wid=qe.waitlist[0].id
    qe.closed=true;db=C.view(qa,'host',true);detail(code)`)
  const id=run('wid'),action='waitApprove:101:'+id
  assert.match(buttonIn(html('#layer'),action),/disabled/)
  assert.match(html('#layer'),/報名已截止/)
  run("qe.closed=false;db=C.view(qa,'host',true);detail(code)")
  assert.doesNotMatch(buttonIn(html('#layer'),action),/disabled/)
  run("C.apply(qa,{type:'join',code,extra:1},'sim-0',false);db=C.view(qa,'host',true);detail(code)")
  assert.match(buttonIn(html('#layer'),action),/disabled/)
  assert.match(html('#layer'),/名額不足.*整組/)
  run("qe.date=C.plus(C.day(),-2);db=C.view(qa,'host',true);detail(code)")
  assert.match(buttonIn(html('#layer'),action),/disabled/)
  assert.match(html('#layer'),/活動已結束/)
})

test('home and calendar show the next-day venue occupancy of an overnight event, without changing start-date accounting',()=>{
  const {run,html}=offline()
  run(`const qa=C.fresh(),lateDate=C.plus(C.day(),-1)
    C.apply(qa,{type:'save',event:{...${JSON.stringify(sample)},date:lateDate,start:'23:00',end:'02:00'}})
    db=C.view(qa,'host',true);goto(0)`)
  assert.match(html('#root'),/今天有 <strong>1<\/strong>/)
  const today=run('C.day()')
  assert.match(html('#root'),new RegExp('aria-label="'+today+'，1 場活動"'))
  assert.equal(run('onDay(C.day()).length'),0,'existing date attribution for financial/food views stays unchanged')
  run("goto(1,C.day())")
  assert.match(html('#root'),/前日 23:00 – 02:00/)
  run("qa.events[0].end='00:00';db=C.view(qa,'host',true);goto(0)")
  assert.match(html('#root'),/今天有 <strong>0<\/strong>/)
})

test('two concurrent manual promotions for parties that cannot both fit never split or overbook a party',{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},async t=>{
  const DB=await openDatabase();t.after(()=>DB.close())
  const origin='https://activity.test',ADMIN_KEY='mock-activity-owner-key-0123456789',env={DB,ADMIN_KEY}
  const proof=n=>String(n).padStart(64,'a'),salt='0'.repeat(32)
  const visitor=()=>{
    const jar=new Map()
    return async (route,body)=>{
      const res=await siteWorker.fetch(new Request(origin+route,{method:'POST',headers:{origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')},body:JSON.stringify(body)}),env)
      for(const line of res.headers.getSetCookie()){const [,k,v]=line.match(/^([^=]+)=([^;]*)/);v?jar.set(k,v):jar.delete(k)}
      return {status:res.status,data:await res.json()}
    }
  }
  const owner=visitor()
  assert.equal((await owner('/api/auth/owner',{key:ADMIN_KEY,username:'boss',salt,proof:proof(1)})).status,200)
  const {invite}=(await owner('/api/club',{type:'load'})).data
  const players=await Promise.all(['aab','bbb','ccc'].map(async (username,i)=>{
    const p=visitor();assert.equal((await p('/api/auth/register',{invite,name:'測試玩家'+i,username,salt,proof:proof(i+2)})).status,200);return p
  }))
  const code=(await owner('/api/club',{type:'save',event:sample})).data.result
  assert.equal((await players[0]('/api/club',{type:'join',code,extra:2})).status,200)
  for(const p of players.slice(1))assert.equal((await p('/api/club',{type:'waitlist',code,extra:1})).status,200)
  assert.equal((await players[0]('/api/club',{type:'leave',code})).status,200)
  const event=(await owner('/api/club',{type:'load'})).data.events.find(e=>e.code===code)
  assert.equal(event.headcount,0);assert.equal(event.waitlist.length,2)
  const results=await Promise.all(event.waitlist.map(p=>owner('/api/club',{type:'waitApprove',code,person:p.id})))
  assert.deepEqual(results.map(r=>r.status).sort(),[200,400])
  const next=(await owner('/api/club',{type:'load'})).data.events.find(e=>e.code===code)
  assert.equal(next.headcount,2);assert.equal(next.people.length,1);assert.equal(next.waitlist.length,1)
  assert.equal(C.party(next.people[0]),2);assert.equal(C.party(next.waitlist[0]),2)
})
