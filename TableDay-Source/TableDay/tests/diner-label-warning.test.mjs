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
   getAll(k){return k in this.fields?[].concat(this.fields[k]):[]}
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



for(const [label,built] of [['hosted',hosted],['portable',portable]])test(label+' warns before changing any similar-name order or mapping and renders zero amounts without a payment action',async()=>{
 const s=C.fresh(),a=C.register(s,'qa-a','合成甲','web'),b=C.register(s,'qa-b','合成乙','web')
 const q=boot(built,s);q.sync();q.run('goto(3,"2027-01-01");manual()')
 let accepted=false;const prompts=[]
 q.context.confirm=msg=>{prompts.push(msg);return accepted}
 const form={fields:{shop:'合成餐館',date:'2027-01-01',clock:'19:00',diner:['合成甲','合成\u00a0甲','合成乙'],label:['菜甲','菜乙','菜丙'],amount:['100','100','100'],fees:'30',discount:'0'},dataset:{},getAttribute:k=>k==='id'?'manual':null}
 q.context.__form=form
 const submit=()=>q.run('submit(__form)')
 await submit();assert.equal(s.orders.length,0);assert.equal(q.calls.length,0)
 assert.match(prompts[0],/名稱格式相近/);assert.match(prompts[0],/合成␠甲/);assert.match(prompts[0],/共同費用/);assert.match(prompts[0],/不同人/)
 assert.match(q.dialog(),/手動新增外送單/)
 accepted=true;await submit();assert.equal(s.orders.length,1);assert.equal(q.calls.length,1)
 const o=s.orders[0]
 assert.deepEqual(C.shares(o).map(r=>r.amount),[11000,11000,11000])
 const panel=q.dialog()
 assert.match(panel,/名稱格式相近/);assert.match(panel,/變更點餐人/)
 assert.match(panel,/name="remember">/)
 assert.doesNotMatch(panel,/name="remember" checked/)
 const selectors=[...panel.matchAll(/<select name="member"[^>]*>.*?<\/select>/g)].map(x=>x[0])
 assert.equal(selectors.length,3)
 assert.doesNotMatch(selectors[0],/\bselected\b/)
 assert.doesNotMatch(selectors[1],/\bselected\b/)
 assert.match(selectors[2],new RegExp(b.id+'" selected'))
 const links={fields:{},dataset:{order:o.id},getAttribute:k=>k==='id'?'matchDiners':null,querySelectorAll:()=>C.shares(o).map(r=>({value:r.name==='合成乙'?b.id:a.id,dataset:{name:r.name,amount:r.amount}}))}
 q.context.__form=links
 accepted=false;await submit();assert.equal(q.calls.length,1);assert.equal(o.links?.length||0,0)
 accepted=true;await submit();assert.equal(q.calls.length,2);assert.equal(o.links.length,3)
 assert.deepEqual(C.shares(o).map(r=>r.amount),[11000,11000,11000],'explicit separate approval does not merge or change cents')
 // If the entries are actually the same diner, owner can use existing rename action.
 const corrected=C.apply(s,{type:'manual',order:{date:'2027-01-01',clock:'19:01',shop:'合成更正餐館',items:form.fields.diner.map((name,i)=>({name,label:'合成菜'+i,qty:1,amount:10000})),fees:[{label:'共同費用',amount:3000}]}})
 q.sync()
 q.run('linkForm("foodLink",'+JSON.stringify(corrected)+',0)')
 assert.match(q.dialog(),/名稱格式相近/)
 assert.doesNotMatch(q.dialog(),/\bselected\b/)
 q.context.__single={fields:{member:a.id},dataset:{kind:'foodLink',id:corrected,k:'0'},getAttribute:k=>k==='id'?'linkForm':null}
 accepted=false
 const beforeSingle=q.calls.length
 await q.run('submit(__single)')
 assert.equal(q.calls.length,beforeSingle)
 C.apply(s,{type:'rename',orderId:corrected,i:1,name:'合成甲'})
 assert.deepEqual(C.shares(s.orders.find(x=>x.id===corrected)).map(r=>r.amount),[21500,11500])
 // Fully discounted rows don't need any manual payment action.
 const zero={date:'2027-01-01',clock:'19:02',shop:'合成全額折抵',items:[{name:'合成甲',label:'菜',qty:1,amount:10000}],fees:[{label:'折抵',amount:-10000}]}
 const free=C.apply(s,{type:'manual',order:zero},a.user,false)
 q.sync()
 assert.match(q.root(),/免收款/)
 const orderHtml=()=>q.run('orderPanel(order('+JSON.stringify(free)+'))')
 assert.match(orderHtml(),/免收款/)
 assert.doesNotMatch(orderHtml(),/data-act="foodPaid:|未收款/)
 const before=q.calls.length
 await q.run('action('+JSON.stringify('foodPaid:'+free+':0')+')')
 assert.equal(q.calls.length,before)
 q.switchUser(a.user,false);q.run('goto(3,"2027-01-01")')
 assert.match(orderHtml(),/免收款/);assert.doesNotMatch(orderHtml(),/待付款|data-act="foodPaid:/)
 // Imported receipt label variation is warned too, but still protected from repeat import.
 q.switchUser();q.run('goto(3);openImport()')
 const rows=receiptRows.flatMap(row=>row==='1 測試豆花 $170.00'?['測試 甲',row]:[row])
 q.context.__receipt=rows.join('\n')
 const beforeImport=s.orders.length
 accepted=false;await q.run('ingest(null,__receipt)');assert.equal(s.orders.length,beforeImport)
 assert.match(prompts.at(-1),/測試␠甲/)
 accepted=true;await q.run('ingest(null,__receipt)');assert.equal(s.orders.length,beforeImport+1)
 const imported=s.orders[0];assert.equal(imported.source,'pdf');assert.equal(imported.total,102400)
 await q.run('ingest(null,__receipt)');assert.equal(s.orders.length,beforeImport+1)
})
