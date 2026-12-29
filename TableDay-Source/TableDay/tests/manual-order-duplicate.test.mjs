import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

import {receiptRows} from './fixtures/synthetic-receipt.mjs'
const C=tableDay()
const hosted=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const portable=(await readFile(new URL('../dist/tableday.html',import.meta.url),'utf8')).match(/<script type="module">([\s\S]*?)<\/script>/)[1]
function boot(built,s){
 const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
 assert.notEqual(source,built)
 const nodes=new Map(),values=new Map(),calls=[]
 const querySelector=k=>{
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 class MockFormData{
   constructor(form){this.fields=form.fields||{}}
   *[Symbol.iterator](){yield* Object.entries(this.fields)}
   getAll(k){return k in this.fields?[this.fields[k]]:[]}
 }
 const context=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,FormData:MockFormData,location:{hash:'',search:'',origin:'https://qa.example'},history:{replaceState(){}},crypto:webcrypto,window:{addEventListener(){}},fetch:async()=>{throw Error('manual review should not use a real network')},document:{querySelector,addEventListener(){},body:querySelector('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){},confirm:()=>true})
 vm.runInContext(source,context)
 let user='host',admin=true
 const run=x=>vm.runInContext(x,context),sync=()=>run('db=live='+JSON.stringify(C.view(s,user,admin))+';raw=null;render()')
 context.__manualUpdate=async action=>{
   const a=structuredClone(action);calls.push(a)
   const result=C.apply(s,a,user,admin);sync();return result
 }
 run('update=__manualUpdate')
 return {context,run,sync,calls,root:()=>querySelector('#root').innerHTML,dialog:()=>querySelector('#layer').innerHTML,switchUser(u='host',owner=true){user=u;admin=owner;sync()}}
}


const plan=(name,clock='19:00',date='2027-01-01')=>({type:'manual',order:{date,clock,shop:'合成餐館',items:[{name,label:'合成便當',qty:1,amount:10000}],fees:[]}})
const duplicate=/沒有重複入帳/
test('core preserves identical manual and receipt duplicate protection, confirms only distinct manual diners',()=>{
 const s=C.fresh()
 C.apply(s,plan('合成甲'))
 const before=structuredClone(s.orders)
 assert.throws(()=>C.apply(s,plan('合成乙')),new RegExp(C.manualOrderConflict))
 assert.deepEqual(s.orders,before)
 C.apply(s,{...plan('合成乙'),separateManual:true})
 assert.equal(s.orders.length,2)
 for(const name of ['合成甲','合成乙','合成 甲']){
   assert.throws(()=>C.apply(s,{...plan(name),separateManual:true}),duplicate)
 }
 assert.throws(()=>C.apply(s,{...plan('合成丙'),fromPDF:true,separateManual:true}),duplicate)
 assert.equal(s.orders.length,2)
 C.apply(s,plan('合成丙','19:01'))
 C.apply(s,plan('合成丙','19:00','2027-01-02'))
 assert.equal(s.orders.length,4)
 const r=C.fresh()
 C.apply(r,{...plan('合成甲'),fromPDF:true})
 assert.throws(()=>C.apply(r,{...plan('合成乙'),separateManual:true}),duplicate)
 assert.equal(r.orders.length,1)
 assert.equal(C.monthReport(s,'2027-01').paid,0)
})

for(const [label,built] of [['hosted',hosted],['portable',portable]])test(label+' manual form warns, allows cancel, confirms exact separate order once, and keeps imported duplicates blocked',async()=>{
 const s=C.fresh()
 C.register(s,'qa-a','合成甲','web')
 C.register(s,'qa-b','合成乙','web')
 C.apply(s,plan('合成甲'))
 const q=boot(built,s);q.sync();q.run('goto(3,"2027-01-01");manual()')
 const form={fields:{shop:'合成餐館',date:'2027-01-01',clock:'19:00',diner:'合成乙',label:'合成便當',amount:'100',fees:'0',discount:'0'},dataset:{},getAttribute:k=>k==='id'?'manual':null}
 q.context.__form=form
 let accept=false;const prompts=[]
 q.context.confirm=msg=>{prompts.push(msg);return accept}
 const submit=()=>q.run('submit(__form)')
 await submit();assert.equal(s.orders.length,1);assert.equal(q.calls.length,1)
 assert.match(prompts[0],/不同的訂單/);assert.match(prompts[0],/合成乙/);assert.match(prompts[0],/19:00/);assert.match(prompts[0],/\$100/)
 assert.match(q.dialog(),/手動新增外送單/)
 accept=true;await submit();assert.equal(s.orders.length,2);assert.equal(q.calls.length,3)
 assert.equal(q.calls[2].separateManual,true)
 assert.match(q.dialog(),/對應會員/)
 await assert.rejects(submit(),duplicate)
 assert.equal(s.orders.length,2);assert.equal(prompts.length,2)
 q.context.__receipt=receiptRows.join('\n')
 await q.run('ingest(null,__receipt)')
 assert.equal(s.orders.length,3)
 assert.equal(s.orders[0].source,'pdf')
 await q.run('ingest(null,__receipt)')
 assert.equal(s.orders.length,3)
 assert.equal(prompts.length,2,'imports never trigger manual override')
})
