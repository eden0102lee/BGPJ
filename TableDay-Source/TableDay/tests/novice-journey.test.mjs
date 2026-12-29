import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

// Execute the actual hosted templates and actions with isolated mock transport and DOM.
// The startup call is invoked by each test, rather than automatically at evaluation.
const built=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
assert.notEqual(source,built)
function boot(hash='',fetcher=async()=>{throw Error('unexpected request')},tab=new Map(),blocked=false){
 const nodes=new Map(),values=new Map(),intervals=[],paths=[]
 const querySelector=k=>{
   if(k==='#issue'&&!nodes.get('#root')?.innerHTML.includes('id="issue"')&&!nodes.get('#layer')?.innerHTML.includes('id="issue"'))return null
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 const session={getItem:k=>blocked?null:tab.get(k)??null,setItem:(k,v)=>{if(blocked)throw Error('storage disabled');tab.set(k,v)},removeItem:k=>tab.delete(k)}
 const context=vm.createContext({URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash,search:'',origin:'https://qa.example',assign(){},reload(){}},history:{replaceState(_a,_b,path){paths.push(path)}},crypto:webcrypto,fetch:fetcher,window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:session,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(fn){intervals.push(fn)},confirm:()=>true})
 vm.runInContext(source,context)
 return {context,run:x=>vm.runInContext(x,context),root:()=>querySelector('#root').innerHTML,dialog:()=>querySelector('#layer').innerHTML,intervals,paths,values,tab}
}
const C=tableDay()

const invitation='1234567890abcdef1234567890abcdef',key='tableday-invitation-context'
function visitor(valid=true){
 let signed=false,checks=0,registered=0
 const s=C.fresh(),member=C.register(s,'synthetic-novice','合成玩家','web')
 const code=C.apply(s,{type:'save',event:{title:'邀請的合成活動',date:C.plus(C.day(),1),start:'18:00',end:'21:00',cap:4,fee:10000,art:0}},'host',true)
 const fetcher=async(url,options)=>{
   if(url==='/api/club')return signed?Response.json({...C.view(s,member.user,false),account:{username:'novice',password:true},stamp:1}):Response.json({error:'請登入'},{status:401})
   if(url==='/api/auth/status')return Response.json({owner:true,line:false})
   if(url==='/api/auth/invite'){checks++;assert.equal(JSON.parse(options.body).invite,invitation);return Response.json({valid})}
   if(url==='/api/auth/register'){registered++;const body=JSON.parse(options.body);assert.equal(body.invite,invitation);assert.ok(body.proof);signed=true;return Response.json({ok:true})}
   if(url==='/api/auth/logout'){signed=false;return Response.json({ok:true})}
   throw Error(url)
 }
 return {code,fetcher,count:()=>[checks,registered]}
}
test('a same-tab refresh during first invitation registration resumes valid invite and original event, then removes transient context',async()=>{
 const f=visitor(),tab=new Map(),one=boot('#invite='+invitation+'&event='+f.code,f.fetcher,tab)
 await one.run('hostedStart()')
 assert.match(one.root(),/id="siteRegister"/);assert.ok(one.paths.includes('/'));assert.ok(!one.root().includes(invitation))
 assert.ok(![...one.values.values()].some(v=>String(v).includes(invitation)))
 const saved=JSON.parse(tab.get(key));assert.deepEqual(Object.keys(saved).sort(),['event','expires','invite']);assert.equal(saved.event,f.code);assert.ok(saved.expires>Date.now()&&saved.expires<=Date.now()+600000)
 const refreshed=boot('',f.fetcher,tab);await refreshed.run('hostedStart()')
 assert.match(refreshed.root(),/id="siteRegister"/);assert.equal(JSON.parse(tab.get(key)).expires,saved.expires)
 assert.equal(refreshed.run('initialEvent'),f.code)
 refreshed.context.fields={name:'合成玩家',username:'novice',password:'Synthetic-pass-123',again:'Synthetic-pass-123'}
 await refreshed.run('hostedSubmit("siteRegister",fields)')
 assert.equal(tab.has(key),false);assert.match(refreshed.dialog(),/邀請的合成活動/);assert.deepEqual(f.count(),[2,1])
 // Signed in sessions and logout must not retain a previous invitation.
 tab.set(key,JSON.stringify(saved));await refreshed.run('action("siteLogout")')
 assert.equal(tab.has(key),false);assert.match(refreshed.root(),/id="siteLogin"/)
})
test('expired or invalid stored invite is discarded; if session storage is unavailable the original invite still works',async()=>{
 const f=visitor(),tab=new Map([[key,JSON.stringify({invite:invitation,event:f.code,expires:Date.now()-100})]])
 const expired=boot('',f.fetcher,tab);await expired.run('hostedStart()')
 assert.equal(tab.has(key),false);assert.match(expired.root(),/重新開啟屋主原本的邀請連結/);assert.deepEqual(f.count(),[0,0])
 const invalid=visitor(false),taken=boot('#invite='+invitation+'&event='+invalid.code,invalid.fetcher,tab);await taken.run('hostedStart()')
 assert.equal(tab.has(key),false);assert.match(taken.root(),/邀請連結已失效/)
 const blocked=boot('#invite='+invitation+'&event='+f.code,f.fetcher,new Map(),true)
 await blocked.run('hostedStart()');assert.match(blocked.root(),/id="siteRegister"/)
 const emptyTab=boot('',f.fetcher,new Map(),true);await emptyTab.run('hostedStart()')
 assert.match(emptyTab.root(),/新朋友請開啟屋主原本給你的邀請連結/)
})
test('explicit incoming page link or independent tab does not inherit a previous invite',async()=>{
 const f=visitor(),tab=new Map(),a=boot('#invite='+invitation+'&event='+f.code,f.fetcher,tab)
 await a.run('hostedStart()');assert.ok(tab.has(key))
 const independent=boot('',f.fetcher,new Map());await independent.run('hostedStart()')
 assert.match(independent.root(),/id="siteLogin"/);assert.ok(tab.has(key))
 const pageLink=boot('#page=5',f.fetcher,tab);await pageLink.run('hostedStart()')
 assert.equal(tab.has(key),false);assert.match(pageLink.root(),/id="siteLogin"/);assert.equal(pageLink.run('invite'),'')
})
test('choosing existing-account login clears temporary invitation and never extends an expired interval',async()=>{
 const f=visitor(),tab=new Map(),q=boot('#invite='+invitation+'&event='+f.code,f.fetcher,tab);await q.run('hostedStart()')
 const expiry=JSON.parse(tab.get(key)).expires;await q.run('action("retryAuth")');assert.equal(JSON.parse(tab.get(key)).expires,expiry)
 await q.run('action("toLogin")');assert.equal(tab.has(key),false);assert.match(q.root(),/id="siteLogin"/)
 const r=boot('#invite='+invitation+'&event='+f.code,f.fetcher,tab);await r.run('hostedStart()')
 r.run('inviteDeadline=Date.now()-1');r.context.fields={name:'合成玩家',username:'novice',password:'Synthetic-pass-123',again:'Synthetic-pass-123'}
 await r.run('hostedSubmit("siteRegister",fields)')
 assert.equal(tab.has(key),false);assert.match(r.root(),/邀請暫存已到期/);assert.deepEqual(f.count().slice(1),[0])
})
test('my activities includes candidate, pending claim explains withdrawal and closed full is labelled as closed',()=>{
 const s=C.fresh(),a=C.register(s,'synthetic-a','合成甲','web'),b=C.register(s,'synthetic-b','合成乙','web')
 const e={title:'合成候補場',date:C.plus(C.day(),2),start:'18:00',end:'20:00',cap:3,fee:10000,art:0}
 const code=C.apply(s,{type:'save',event:e},'host',true)
 const act=(m,op)=>C.apply(s,op,m.user,false)
 act(a,{type:'join',code,extra:1});act(b,{type:'waitlist',code,extra:1})
 const q=boot(),sync=m=>{q.context.view=C.view(s,m.user,false);q.run('db=view;raw=null;render()')}
 sync(b);q.run('goto(0);filter="我的活動";render()');assert.match(q.root(),/我的活動/);assert.match(q.run('homeList()'),/合成候補場/);assert.match(q.run('homeList()'),/候補中/)
 act(b,{type:'leaveWaitlist',code});sync(b);assert.doesNotMatch(q.run('homeList()'),/合成候補場/)
 const bill=C.view(s,a.user,false).bills[0],ref=act(a,{type:'claim',ref:bill.ref,amount:bill.amount,method:'現金'})
 sync(a);q.run('detail('+JSON.stringify(code)+')');assert.match(q.dialog(),/先到「我的帳單」撤回核銷申請/);assert.match(q.dialog(),/data-act="page:5"/);assert.doesNotMatch(q.dialog(),/data-act="leave:/)
 assert.throws(()=>act(a,{type:'leave',code}),/待核銷/)
 act(a,{type:'review',kind:'claim',id:ref,decision:'withdrawn'});sync(a);q.run('detail('+JSON.stringify(code)+')');assert.match(q.dialog(),/data-act="leave:/)
 act(a,{type:'attend',code,extra:2});C.apply(s,{type:'save',event:{...e,code,closed:true}},'host',true)
 sync(b);q.run('detail('+JSON.stringify(code)+')');assert.match(q.dialog(),/已截止/);assert.match(q.dialog(),/目前不開放報名或新增候補/);assert.doesNotMatch(q.dialog(),/name="wait"/)
 assert.equal(C.status(C.view(s,b.user,false).events[0]),'已額滿','display-only priority must not change core status')
})
