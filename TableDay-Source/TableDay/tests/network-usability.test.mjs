import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import {openDatabase,serve} from '../site/dev.mjs'

const built=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
assert.notEqual(built,source)
const C=tableDay(),defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function boot(fetcher,hash=''){
 const nodes=new Map(),values=new Map(),intervals=[],timers=new Map();let n=0
 const q=k=>{
   if(k==='#issue'&&!nodes.get('#root')?.innerHTML.includes('id="issue"')&&!nodes.get('#layer')?.innerHTML.includes('id="issue"'))return null
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',hidden:true,classList:{add(){},remove(){}},dataset:{},focus(){},querySelector:q,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 const context=vm.createContext({URL,URLSearchParams,TextDecoder,TextEncoder,AbortController,location:{hash,search:'',origin:'https://qa.example',assign(){},reload(){}},history:{replaceState(){}},crypto:webcrypto,fetch:fetcher,window:{addEventListener(){}},document:{querySelector:q,addEventListener(){},body:q('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout:id=>timers.delete(id),setTimeout(fn,ms){timers.set(++n,{fn,ms});return n},setInterval(fn){intervals.push(fn)},confirm:()=>true})
 vm.runInContext(source,context)
 return {context,run:x=>vm.runInContext(x,context),root:()=>q('#root').innerHTML,dialog:()=>q('#layer').innerHTML,status:()=>q('#network-status').textContent,issue:()=>q('#issue')?.textContent,intervals,timers}
}

test('hosted startup shows progress before fetch, bounded reads time out and retry is offered',async()=>{
 let calls=0
 const q=boot(async(url,opts)=>{
   if(url==='/api/club'){
     calls++
     assert.ok(opts.signal)
     return new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}))
   }
   if(url==='/api/auth/status')return Response.json({owner:true,line:false})
   throw Error(url)
 })
 const start=q.run('hostedStart()')
 assert.match(q.root(),/正在確認登入狀態/)
 assert.equal(q.timers.size,1)
 const [deadline]=q.timers.values();assert.equal(deadline.ms,12000);deadline.fn()
 await start
 assert.equal(calls,1)
 assert.match(q.root(),/讀取逾時/)
 assert.match(q.root(),/重新讀取登入方式/)
 assert.equal(q.timers.size,0)
})

test('poll errors remain visible without replacing data; successful poll recovers; busy action is not repeated',async()=>{
 const s=C.fresh(),member=C.register(s,'mock-player','合成會員'),view={...C.view(s,member.user,false),stamp:1,account:{username:'mock',password:true}}
 let mode='ok',calls=0;const pending=defer()
 const q=boot(async(url,opts)=>{
   assert.equal(url,'/api/club');calls++
   if(mode==='offline')throw Error('offline')
   if(mode==='pending')return pending.promise
   return Response.json(view)
 })
 await q.run('hostedStart()')
 const old=q.root();mode='offline';await q.intervals[0]()
 assert.equal(q.root(),old)
 assert.match(q.status(),/畫面可能不是最新/)
 mode='ok';await q.intervals[0]()
 assert.equal(q.status(),'')
 mode='pending';const wait=q.run('guard(()=>request({type:"join",code:"101",extra:0}))')
 assert.match(q.status(),/處理中.*勿重複送出/)
 const before=calls
 await q.run('guard(()=>request({type:"join",code:"101",extra:0}))')
 assert.equal(calls,before)
 pending.resolve(Response.json(view));await wait
 assert.equal(q.status(),'')
 q.run('edit()')
 assert.match(q.dialog(),/id="issue" role="alert" aria-live="assertive"/)
})

test('normal logout failure does not pretend to sign out; successful retry through real local Worker clears the view',async t=>{
 if(Number(process.versions.node.split('.')[0])<24){t.skip('Node 24 needed');return}
 const DB=await openDatabase(),server=await serve({port:0,env:{DB,ADMIN_KEY:'synthetic-network-only-20261229'}})
 t.after(async()=>{await new Promise(done=>server.close(done));DB.close()})
 const origin='http://127.0.0.1:'+server.address().port,jar=new Map();let failLogout=false,logoutCalls=0
 const q=boot(async(path,opts)=>{
   if(path==='/api/auth/logout'){logoutCalls++;assert.equal(opts.signal,undefined);if(failLogout)throw Error('offline')}
   const url=new URL(path,origin);assert.equal(url.origin,origin)
   const headers=new Headers(opts.headers);headers.set('origin',origin)
   if(jar.size)headers.set('cookie',[...jar].map(([n,v])=>n+'='+v).join('; '))
   const res=await fetch(url,{...opts,headers})
   for(const c of res.headers.getSetCookie()){let pair=c.split(';')[0],i=pair.indexOf('='),n=pair.slice(0,i),v=pair.slice(i+1);if(v)jar.set(n,v);else jar.delete(n)}
   return res
 })
 q.context.values={key:'synthetic-network-only-20261229',username:'netowner',password:'Synthetic-network-47!',again:'Synthetic-network-47!'}
 await q.run('(async()=>post("auth/owner",{...values,...await newPassword(values)}))()')
 await q.run('hostedStart()');assert.match(q.root(),/近期活動/)
 q.run('hostedAccount()');failLogout=true;await q.run('guard(()=>action("siteLogout"))')
 assert.equal(logoutCalls,1);assert.equal(q.run('db!==null'),true);assert.match(q.issue(),/尚無法確認已登出.*共用裝置/)
 failLogout=false;await q.run('guard(()=>action("siteLogout"))')
 assert.equal(logoutCalls,2);assert.equal(q.run('db===null'),true);assert.match(q.root(),/id="siteLogin"/)
})
