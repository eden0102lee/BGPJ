import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import {openDatabase,serve} from '../site/dev.mjs'

const C=tableDay(),built=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const portable=(await readFile(new URL('../dist/tableday.html',import.meta.url),'utf8')).match(/<script type="module">([\s\S]*?)<\/script>/)[1]
const event={title:'合成報名團',date:C.plus(C.day(),3),start:'18:00',end:'21:00',cap:3,fee:10000,art:0,note:''}
function boot(built,fetcher=async()=>{throw Error('unexpected request')}){
 const code=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
 assert.notEqual(code,built)
 const nodes=new Map(),values=new Map()
 const q=k=>{if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',hidden:false,dataset:{},classList:{add(){},remove(){}},focus(){},querySelector:q,querySelectorAll:()=>[],scrollIntoView(){}});return nodes.get(k)}
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 class FormData{constructor(f){this.v=f.fields} *[Symbol.iterator](){yield* Object.entries(this.v)}}
 const context=vm.createContext({URL,URLSearchParams,TextDecoder,TextEncoder,FormData,location:{hash:'',search:'',origin:'https://qa.example',assign(){},reload(){}},history:{replaceState(){}},crypto:webcrypto,fetch:fetcher,window:{addEventListener(){}},document:{querySelector:q,addEventListener(){},body:q('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){},confirm:()=>true})
 vm.runInContext(code,context);const run=s=>vm.runInContext(s,context)
 return {context,run,dialog:()=>q('#layer').innerHTML,issue:()=>q('#issue').textContent,async submit(fields,dataset,submitter={}){
   context.testForm={fields,dataset,getAttribute:k=>k==='id'?'guest':null};context.testSubmitter=submitter;return run('submit(testForm,testSubmitter)')
 }}
}
const stale='報名資料已在其他裝置更新，請重新開啟活動確認最新資料。'
const baseline=html=>html.match(/data-attendance-baseline="([^"]+)"/)?.[1].replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>')
const guestFields=(count,memo='')=>({count:String(count),arrival:'18:10',departure:'20:50',memo})
for(const [name,app] of [['hosted',built],['portable',portable]])test(name+' attendance captures frozen baseline, refreshes stale edit without auto submit or overwriting newer party',async()=>{
 const s=C.fresh(),m=C.register(s,'synthetic-member','合成甲'),id=C.apply(s,{type:'save',event},'host',true)
 C.apply(s,{type:'join',code:id,extra:0,arrival:'18:00',departure:'21:00',memo:'舊備註'},m.user,false)
 const q=boot(app),view=()=>({...C.view(s,m.user,false),account:{username:'synthetic',password:true}})
 const sync=()=>{q.context.testView=view();q.run('db=live=testView;raw=null;render()')}
 sync();q.run('detail('+JSON.stringify(id)+')')
 const original=baseline(q.dialog());assert.equal(JSON.parse(original).extra,0);assert.equal(JSON.parse(original).memo,'舊備註')
 // A second tab has now successfully increased the party.
 C.apply(s,{type:'attend',code:id,extra:2,arrival:'18:00',departure:'21:00',memo:'另一頁新版'},m.user,false)
 sync() // Only root redraw: the already-open form still has its own snapshot.
 assert.equal(baseline(q.dialog()),original)
 const writes=[],reads=[]
 q.context.mockUpdate=async a=>{writes.push(structuredClone(a));throw Object.assign(Error(stale),{status:400})}
 q.context.mockRead=async a=>{reads.push(structuredClone(a));return view()}
 q.run('update=mockUpdate;request=mockRead')
 await q.submit(guestFields(1,'我的未送出備註'),{code:id,mode:'attend',attendanceBaseline:original})
 assert.deepEqual(writes[0].attendanceBaseline,JSON.parse(original));assert.equal(writes.length,1);assert.deepEqual(reads,[{type:'load'}])
 assert.match(q.dialog(),/其他裝置的報名資料已更新/);assert.match(q.dialog(),/我的未送出備註/);assert.match(q.dialog(),/尚未寫入/)
 assert.match(q.dialog(),/name="count"[^>]*value="3"/);assert.equal(JSON.parse(baseline(q.dialog())).extra,2);assert.match(q.dialog(),/另一頁新版/)
 assert.equal(C.view(s,m.user,false).bills[0].amount,30000)
 // The normal write after a deliberate new edit carries the new snapshot.
 q.context.mockUpdate=async a=>{writes.push(structuredClone(a));C.apply(s,a,m.user,false);sync()}
 q.run('update=mockUpdate')
 await q.submit(guestFields(3,'確認後重新輸入'),{code:id,mode:'attend',attendanceBaseline:baseline(q.dialog())})
 assert.equal(writes.length,2);assert.equal(writes[1].attendanceBaseline.extra,2)
 assert.equal(C.view(s,m.user,false).bills[0].amount,30000);assert.match(q.dialog(),/確認後重新輸入/)
})
for(const cap of [2,3])test('known rejected join refreshes capacity ('+cap+' seats) on real local Worker, preserves draft and no duplicate mutation',async t=>{
 if(Number(process.versions.node.split('.')[0])<24){t.skip('Node24 needed');return}
 const DB=await openDatabase(),server=await serve({port:0,env:{DB,ADMIN_KEY:'synthetic-attendance-owner-only'}})
 t.after(async()=>{await new Promise(r=>server.close(r));DB.close()})
 const origin='http://127.0.0.1:'+server.address().port
 function client(){
  const jar=new Map(),calls=[]
  const fetcher=async(url,opts)=>{
   calls.push({url,body:JSON.parse(opts.body)})
   const r=await fetch(origin+url,{...opts,headers:{...opts.headers,origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}})
   for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');p.slice(i+1)?jar.set(p.slice(0,i),p.slice(i+1)):jar.delete(p.slice(0,i))}
   return r
  }
  return Object.assign(boot(built,fetcher),{calls})
 }
 const owner=client(),a=client(),b=client()
 const password='Synthetic-only-47!'
 owner.context.fields={key:'synthetic-attendance-owner-only',username:'ownerqa',password,again:password}
 await owner.run('hostedSubmit("siteOwner",fields)')
 const code=await owner.run('update('+JSON.stringify({type:'save',event:{...event,cap}})+')')
 const invite=owner.run('db.invite')
 for(const [c,username,name] of [[a,'playeraaa','合成甲'],[b,'playerbbb','合成乙']]){
   c.context.fields={username,name,password,again:password};c.context.testInvite=invite
   // Open a normal valid invitation context before creating the synthetic account.
   c.run('invite=testInvite;beginInviteContext()')
   await c.run('hostedSubmit("siteRegister",fields)')
   c.run('detail('+JSON.stringify(code)+')')
 }
 await a.submit(guestFields(2,'已占最後兩席'),{code,mode:'join'})
 const start=b.calls.length
 await b.submit(guestFields(2,'原先草稿 🎲'),{code,mode:'join'})
 assert.equal(b.calls.slice(start).filter(x=>x.body.type==='join').length,1)
 assert.equal(b.calls.slice(start).filter(x=>x.body.type==='load').length,1)
 assert.match(b.dialog(),/活動名額或報名狀態已更新/);assert.match(b.dialog(),cap===2?/已額滿/:/僅剩 1 席，可加入候補/)
 assert.match(b.dialog(),/name="count"[^>]*value="2"/);assert.match(b.dialog(),/原先草稿 🎲/)
 assert.match(b.dialog(),/name="arrival"[^>]*>[\s\S]*?value="18:10" selected/)
 assert.match(b.dialog(),new RegExp('data-seats="'+(cap-2)+'" disabled'))
 assert.equal(b.run('db.bills.length'),0)
 await b.submit(guestFields(2,'原先草稿 🎲'),{code,mode:'join'},{name:'wait'})
 assert.match(b.dialog(),/已加入候補/);assert.match(b.dialog(),/共 2 人/)
 assert.equal(b.calls.slice(start).filter(x=>x.body.type==='waitlist').length,1)
})
test('blank stepper returns to one person, valid steps retain ordinary bounds',()=>{
 const q=boot(built),minus={},plus={},total={},join={dataset:{seats:'3'}},box={querySelector:k=>k.includes('-1')?minus:k.includes('"1"')?plus:total}
 q.context.el={max:'3',value:'',disabled:false,dataset:{party:'10000'},closest:()=>box,form:{querySelector:()=>join}}
 q.run('syncParty(el,1)');assert.equal(q.context.el.value,1);assert.equal(total.textContent,'$100')
 q.run('syncParty(el,1);syncParty(el,1);syncParty(el,1)');assert.equal(q.context.el.value,3);assert.equal(plus.disabled,true)
 q.run('syncParty(el,-1);syncParty(el,-1);syncParty(el,-1)');assert.equal(q.context.el.value,1);assert.equal(minus.disabled,true)
})

test('lost refresh or uncertain mutation preserves original draft form and never auto-resends',async()=>{
 const s=C.fresh(),m=C.register(s,'synthetic-member','合成甲'),id=C.apply(s,{type:'save',event},'host',true)
 C.apply(s,{type:'join',code:id,extra:0},m.user,false)
 const q=boot(built);q.context.view=C.view(s,m.user,false);q.run('db=live=view;raw=null;detail('+JSON.stringify(id)+')')
 const old=baseline(q.dialog()),writes=[],reads=[]
 q.context.mockUpdate=async a=>{writes.push(a);throw Object.assign(Error(stale),{status:400})}
 q.context.mockRead=async a=>{reads.push(a);throw Error('連線中斷')}
 q.run('update=mockUpdate;request=mockRead')
 await assert.rejects(q.submit(guestFields(1,'保留未送出草稿'),{code:id,mode:'attend',attendanceBaseline:old}),/未能讀取最新報名狀態。原草稿仍保留/)
 assert.equal(baseline(q.dialog()),old);assert.equal(writes.length,1);assert.equal(reads.length,1)
 q.context.mockUpdate=async a=>{writes.push(a);throw Error('連線中斷，操作結果尚未確認。')}
 q.run('update=mockUpdate')
 await assert.rejects(q.submit(guestFields(1,'未確認結果'),{code:id,mode:'attend',attendanceBaseline:old}),/操作結果尚未確認/)
 assert.equal(writes.length,2);assert.equal(reads.length,1,'uncertain result must not auto-retry or reload the form')
})

for(const approved of [false,true])test('stale attendance modal refreshes and locks after another tab '+(approved?'has claim approved':'submits pending claim')+' on real localhost Worker',async t=>{
 if(Number(process.versions.node.split('.')[0])<24){t.skip('Node24 needed');return}
 const DB=await openDatabase(),server=await serve({port:0,env:{DB,ADMIN_KEY:'synthetic-claim-lock-owner-only'}})
 t.after(async()=>{await new Promise(r=>server.close(r));DB.close()})
 const origin='http://127.0.0.1:'+server.address().port
 function transport(){
  const jar=new Map(),calls=[]
  const fetcher=async(url,opts)=>{
   const r=await fetch(origin+url,{...opts,headers:{...opts.headers,origin,cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}})
   calls.push({url,body:JSON.parse(opts.body),status:r.status})
   for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');p.slice(i+1)?jar.set(p.slice(0,i),p.slice(i+1)):jar.delete(p.slice(0,i))}
   return r
  }
  return {fetcher,calls}
 }
 const ownTransport=transport(),memberTransport=transport(),owner=boot(built,ownTransport.fetcher),a=boot(built,memberTransport.fetcher),password='Synthetic-only-47!'
 owner.context.fields={key:'synthetic-claim-lock-owner-only',username:'ownerqa',password,again:password}
 await owner.run('hostedSubmit("siteOwner",fields)')
 const code=await owner.run('update('+JSON.stringify({type:'save',event})+')')
 a.context.fields={username:'playerqa',name:'合成甲',password,again:password};a.context.testInvite=owner.run('db.invite')
 a.run('invite=testInvite;beginInviteContext()');await a.run('hostedSubmit("siteRegister",fields)')
 a.run('detail('+JSON.stringify(code)+')')
 await a.submit(guestFields(2,'已報名兩位'),{code,mode:'join'})
 const staleBaseline=baseline(a.dialog());assert.equal(JSON.parse(staleBaseline).extra,1)
 assert.doesNotMatch(a.dialog(),/name="count"[^>]*disabled/);assert.match(a.dialog(),/待付 \$200/)
 const b=boot(built,memberTransport.fetcher);await b.run('hostedStart()')
 const ref=b.run('db.bills.find(x=>x.code==='+JSON.stringify(code)+').ref')
 await b.run('update('+JSON.stringify({type:'claim',ref,amount:20000,method:'現金',memo:'合成申請'})+')')
 if(approved){
   await owner.run('hostedStart()')
   const claim=owner.run('db.claims.find(c=>c.ref==='+JSON.stringify(ref)+'&&c.state==="pending").id')
   await owner.run('update('+JSON.stringify({type:'review',kind:'claim',id:claim,decision:'approved'})+')')
 }
 const start=memberTransport.calls.length
 await a.submit(guestFields(3,'未送出的三人草稿'),{code,mode:'attend',attendanceBaseline:staleBaseline})
 assert.deepEqual(memberTransport.calls.slice(start).map(x=>[x.body.type,x.status]),[['attend',400],['load',200]],'one rejected mutation and one read, never a replay')
 const html=a.dialog()
 assert.match(html,/付款核銷狀態已更新/);assert.match(html,/未送出的三人草稿/);assert.match(html,/尚未寫入/)
 assert.match(html,/name="count"[^>]*value="2"[^>]*disabled/)
 assert.match(html,/data-step="-1"[^>]*disabled/);assert.match(html,/data-step="1"[^>]*disabled/)
 assert.doesNotMatch(html,/data-act="leave:/);assert.match(html,/data-act="page:5"/)
 assert.equal(a.run('db.bills.find(x=>x.ref==='+JSON.stringify(ref)+').amount'),20000)
 assert.equal(a.run('db.bills.find(x=>x.ref==='+JSON.stringify(ref)+').waiting'),!approved)
 assert.equal(a.run('db.bills.find(x=>x.ref==='+JSON.stringify(ref)+').paid'),approved)
 assert.equal(a.run('db.events.find(e=>e.code==='+JSON.stringify(code)+').people.find(p=>p.mine).extra'),1)
 assert.equal(a.run('db.events.find(e=>e.code==='+JSON.stringify(code)+').people.find(p=>p.mine).memo'),'已報名兩位')
 assert.equal(JSON.parse(baseline(html)).extra,1)
 assert.match(html,approved?/收款已確認.*請洽屋主/:/待核銷[\s\S]*撤回核銷申請/)
})
