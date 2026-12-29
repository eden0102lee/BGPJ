import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

const C=tableDay()
const helper=await readFile(new URL('../client/report.js',import.meta.url),'utf8')
const R=vm.runInNewContext(helper+'\nvenueReportTools('+JSON.stringify(C.categories)+')')
function sample(){
 const s=C.fresh(),m=C.register(s,'test-monthly-member','PRIVATE_MEMBER','web')
 const income=(date,fee,extra=0)=>{
   const code=C.apply(s,{type:'save',event:{date,title:'PRIVATE_ACTIVITY_TITLE',start:'19:00',end:'22:00',art:0,cap:5,fee,note:''}})
   C.apply(s,{type:'add',code,member:m.id,extra})
   C.apply(s,{type:'pay',code,person:s.events.at(-1).people[0].id,state:'paid'})
 }
 const expense=(date,amount,cat)=>C.apply(s,{type:'expense',date,cat,label:'PRIVATE_EXPENSE_DETAIL',amount})
 income('2026-11-15',10100);expense('2026-11-15',2000,1)
 income('2026-12-15',12345,1);expense('2026-12-20',3456,0)
 income('2027-01-15',10000);expense('2027-01-05',1234,2)
 const orderId=C.apply(s,{type:'manual',order:{date:'2027-01-15',shop:'PRIVATE_FOOD_SHOP',items:[{name:'PRIVATE_DINER',label:'PRIVATE_MEAL',qty:1,amount:77777}],fees:[]}})
 C.apply(s,{type:'linkFood',orderId,name:'PRIVATE_DINER',member:m.id})
 C.apply(s,{type:'foodPaid',orderId,name:'PRIVATE_DINER',on:true})
 return {s,m,month:'2027-01',previous:'2026-12',older:'2026-11'}
}
const normalize=x=>JSON.parse(JSON.stringify(x))
function assertPublic(csv){
 assert.ok(csv.startsWith('\ufeff'))
 assert.doesNotMatch(csv,/PRIVATE_|外送|姓名|活動名稱|付款狀態/)
 assert.ok(csv.includes('"項目","分類","比例（%）","金額（新臺幣元）"'))
}

test('public report month selection defaults to the preceding month, keeps valid choices and excludes future months',()=>{
 const current={month:'2027-01',previousMonth:'2026-12'}
 const list={'2026-09':{},'2026-11':{},'2027-01':{},'2027-02':{},'bogus':{}}
 assert.deepEqual(normalize(R.selection(list,current)),{months:['2026-12','2026-11','2026-09'],selected:'2026-12'})
 assert.equal(R.selection(list,current,'2026-09').selected,'2026-09')
 assert.equal(R.selection(list,current,'2027-02').selected,'2026-12')
 assert.deepEqual(normalize(R.selection({}, {month:'2000-01',previousMonth:'1999-12'})),{months:[],selected:''})
})

test('monthly comparison and CSV use core aggregates and exact cents without personal details or food pass-through',()=>{
 const {s,month,previous}=sample(),r=C.monthReport(s,month),p=C.monthReport(s,previous)
 assert.equal(r.paid,10000);assert.equal(r.spent,1234);assert.equal(r.net,8766);assert.equal(r.budget,24690)
 assert.equal(r.previousNet,21234);assert.equal(p.budget,10100)
 assert.deepEqual(normalize(R.comparison(r,p)).map(x=>[x.current,x.previous,x.difference]),[
   [10000,24690,-14690],[1234,3456,-2222],[8766,21234,-12468],[24690,10100,14590]
 ])
 const csv=R.csv(r,p)
 assertPublic(csv)
 assert.match(csv,/"2027-01","2026-12","入場費實收","合計",,100\.00/)
 assert.match(csv,/"2027-01","2026-12","實際支出","合計",,12\.34/)
 assert.match(csv,/"2027-01","2026-12","結餘","合計",,87\.66/)
 assert.match(csv,/"2027-01","2026-12","本月預算（上月實收入場費）","合計",,246\.90/)
 assert.match(csv,/"2027-01","2026-12","預算分配","場地費",50,123\.45/)
 assert.match(csv,/"2027-01","2026-12","預算分配","桌遊支出",30,74\.07/)
 assert.match(csv,/"2027-01","2026-12","預算分配","雜項",20,49\.38/)
 assert.match(csv,/"2027-01","2026-12","實際支出","雜項",,12\.34/)
 assert.match(csv,/"2026-12","2026-11","入場費實收","合計",,246\.90/)
 // Existing owner-set monthly proportions remain exactly as the core report calculates them.
 C.apply(s,{type:'ratios',month,ratios:[40,35,25]})
 const custom=C.monthReport(s,month),customCsv=R.csv(custom,p)
 for(const c of custom.cats)assert.ok(customCsv.includes('"預算分配","'+c.label+'",'+c.ratio+','+(c.plan/100).toFixed(2)))
 assert.equal(custom.cats.reduce((sum,c)=>sum+c.plan,0),custom.budget)
 // Even if caller-supplied extra report fields contain identifiers, they are never projected.
 const polluted=structuredClone(custom)
 polluted.cats[0].label='PRIVATE_CATEGORY'
 polluted.paymentRecords=[{name:'PRIVATE_RECORD'}]
 assertPublic(R.csv(polluted,p))
})

test('export uses archived public aggregates, supports zero months and rejects incomplete amounts',()=>{
 const {s,month,previous}=sample(),before=R.csv(C.monthReport(s,month),C.monthReport(s,previous))
 const events=s.events.filter(e=>e.date.startsWith(previous))
 C.closeMonths(s,{events,orders:[]});s.events=s.events.filter(e=>!events.includes(e))
 assert.equal(R.csv(C.monthReport(s,month),C.monthReport(s,previous)),before)
 const empty=C.monthReport(C.upgrade(C.fresh()),'2000-01')
 const csv=R.csv(empty)
 assertPublic(csv);assert.match(csv,/"2000-01","1999-12","本月預算（上月實收入場費）","合計",,0\.00/)
 const bad={...empty,paid:null}
 assert.throws(()=>R.csv(bad),/金額不完整/)
})

const hosted=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const offline=(await readFile(new URL('../dist/tableday.html',import.meta.url),'utf8')).match(/<script type="module">([\s\S]*?)<\/script>/)[1]
function boot(built){
 const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
 assert.notEqual(source,built)
 const nodes=new Map(),values=new Map(),listeners=new Map(),downloads=[],blobs=[]
 const querySelector=k=>{
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){},appendChild(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 class MockURL extends URL{
   static createObjectURL(blob){blobs.push(blob);return 'blob:public-report'}
   static revokeObjectURL(){}
 }
 const context=vm.createContext({console,URL:MockURL,URLSearchParams,TextDecoder,TextEncoder,Blob,location:{hash:'',search:'',origin:'https://qa.example'},history:{replaceState(){}},crypto:webcrypto,window:{addEventListener(){}},fetch:async()=>{throw Error('public report unexpectedly made a network request')},document:{querySelector,addEventListener(k,f){if(!listeners.has(k))listeners.set(k,[]);listeners.get(k).push(f)},body:querySelector('body'),visibilityState:'visible',createElement(){return {click(){downloads.push(this.download)},remove(){}}}},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
 vm.runInContext(source,context)
 return {run:x=>vm.runInContext(x,context),root:()=>querySelector('#root').innerHTML,downloads,blobs,async choose(v){
   const target={id:'reportCompare',value:v,dataset:{},matches(){return false}}
   for(const fn of listeners.get('change')||[])await fn({target})
 }}
}
for(const [label,built] of [['hosted',hosted],['portable',offline]])test(label+' report page lets all roles select and export the same public-only comparison',async()=>{
 const {s,m,month,older}=sample(),q=boot(built)
 const go=admin=>{
   const data=C.view(s,admin?'host':m.user,admin)
   q.run('db=live='+JSON.stringify(data)+';raw=null;goto(2,"'+month+'-15")')
 }
 go(false)
 assert.match(q.root(),/月份收支比較/)
 assert.match(q.root(),/id="reportCompare"/)
 assert.match(q.root(),/selected value="2026-12"/)
 assert.match(q.root(),/下載公開月報 CSV/)
 assert.doesNotMatch(q.root(),/data-act="export"/)
 await q.choose(older)
 assert.match(q.root(),/selected value="2026-11"/)
 await q.run('action("exportPublicReport")')
 const readBlob=async()=>new TextDecoder('utf-8',{ignoreBOM:true}).decode(await q.blobs.at(-1).arrayBuffer())
 const publicCSV=await readBlob()
 assert.equal(publicCSV,R.csv(C.monthReport(s,month),C.monthReport(s,older)))
 assertPublic(publicCSV)
 assert.match(q.downloads.at(-1),/2027-01_對比_2026-11\.csv$/)
 // Owner has a separate private-ledger export; the public export remains identical.
 go(true)
 assert.match(q.root(),/data-act="export"/)
 await q.run('action("exportPublicReport")')
 assert.equal(await readBlob(),publicCSV)
 // A super player may see all payment records, but public CSV must still be aggregate.
 C.apply(s,{type:'role',id:m.id,role:'super'})
 go(false)
 assert.match(q.root(),/全月付款紀錄/)
 assert.doesNotMatch(q.root(),/data-act="export"/)
 await q.run('action("exportPublicReport")')
 assert.equal(await readBlob(),publicCSV)
 q.run('goto(2,"2000-01-15")')
 assert.doesNotMatch(q.root(),/id="reportCompare"/)
 await q.run('action("exportPublicReport")')
 assert.match(q.downloads.at(-1),/2000-01\.csv$/)
})
