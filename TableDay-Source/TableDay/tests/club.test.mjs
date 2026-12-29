import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {webcrypto,createHmac} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import app from '../dist/server/index.js'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const c=tableDay(),R=c.R
const text=`2026 年 12 月 27 日
下午 6:21
小宇，感謝您的訂單
以下是您在巷口牛肉麵訂購的電子明細。
總計 $1,024.00
$45.00
已使用 Uber One 優惠和其他獎勵
小宇 (您)
1 雙料冠軍麵 (牛肉+牛肚) $370.00
要蔥, 細麵
阿哲
1 招牌原汁牛肉麵 $310.00
要蔥, 粗麵
米米
1 招牌原汁牛肉麵 $310.00
要蔥, 粗麵
餐點小計金額 $990.00
外送費 $10.00
服務費 $69.00
外送費優惠 -$10.00
會員獎勵 -$35.00
款項
本段不應進入訂單
訂單詳細資訊
詳細地址`
test('receipt totals and deductions, ignore promo summary and payment info',()=>{
 const o=R.parse(text),s=c.fresh()
 assert.equal(o.clock,'18:21');assert.equal(o.total,102400);assert.equal(o.subtotal,99000)
 assert.equal(o.date,'2026-12-27');assert.equal(o.fees.length,4)
 assert.deepEqual(R.split(o).map(x=>x.amount),[38200,32100,32100])
 assert.deepEqual(R.split(o,'ratio').map(x=>x.amount),[38300,32100,32000])
 assert.ok(!JSON.stringify(o).includes('地址'))
 c.addOrder(s,o)
 assert.throws(()=>c.addOrder(s,o),/重複/)
 assert.throws(()=>R.parse(text.replace('69.00','59.00')),/不符/)
 assert.throws(()=>R.parse(text.replace('370.00','369.00')),/不符/)
 assert.throws(()=>R.parse('PDF'),/電子明細/)
})
test('multiple items for one person and negative charges',()=>{
 const o=R.parse(text.replace('要蔥, 細麵\n阿哲','要蔥, 細麵').replace('$1,024.00','$934.00').replace('$69.00','$9.00').replace('-$35.00','-$65.00'))
 assert.deepEqual(R.split(o).map(r=>r.amount),[65200,28200])
})
test('allocation preserves every cent for different order sizes and discounts',()=>{
 for(let n=1;n<=15;n++)for(let k=0;k<42;k++){
 const items=Array.from({length:n},(_,j)=>({amount:15+((j+k*53)*1001)%20213,name:String(j)}))
 const sub=items.reduce((v,i)=>v+i.amount,0)
 for(const total of [0,sub-1,sub+1,Math.round(.47*sub),sub+8800])for(const method of ['equal','ratio']){
 const r=R.split({items,total},method)
 assert.ok(r.every(t=>t.amount>=0));assert.equal(r.reduce((v,x)=>v+x.amount,0),total)
 }
 }
})
const event={title:'週末測試',cap:1,fee:10000,place:'A 桌',date:c.plus(c.day(),1),start:'14:00',end:'18:00',art:1}
test('calendar prevents overlaps, allows adjacent sessions but rejects other tables, checks fees and cancellation',()=>{
 const s=c.fresh()
 assert.equal(c.apply(s,{type:'save',event}),'101')
 assert.throws(()=>c.apply(s,{type:'save',event}),/重疊/)
 assert.throws(()=>c.apply(s,{type:'save',event:{...event,place:'B 桌'}}),/重疊/)
 c.apply(s,{type:'save',event:{...event,start:'18:00',end:'19:00'}})
 assert.match(c.bot(s,'時段 明天','a'),/信義桌遊小屋/)
 c.bot(s,'參加 101','a','小雨')
 assert.throws(()=>c.bot(s,'參加 101','b','阿晴'),/額滿/)
 assert.throws(()=>c.bot(s,'取消 101','b'),/沒有報名/)
 c.bot(s,'取消 101','a')
 c.apply(s,{type:'add',code:'101',name:'甲'})
 const person=s.events[0].people[0].id
 assert.throws(()=>c.apply(s,{type:'pay',person,code:'101',state:'paid'},'guest',false),/權限/)
 c.apply(s,{type:'pay',person,code:'101',state:'paid'})
 assert.throws(()=>c.apply(s,{type:'remove',code:'101',person}),/退款/)
 assert.equal(c.view(s,'guest',false).events[0].people[0].name,undefined)
})
test('receipt paid lock protects amounts',()=>{
 const s=c.fresh(),o=c.addOrder(s,R.parse(text))
 c.apply(s,{type:'foodPaid',orderId:o.id,name:'小宇',on:true})
 assert.throws(()=>c.apply(s,{type:'method',orderId:o.id,method:'ratio'}),/收款/)
 assert.equal(c.shares(o)[0].paid,true)
})
function mockDB(){
 let row
 return {prepare(){return {first:async()=>row,bind(data,rev=0){return {async run(){if((row?.revision||0)!==rev)return {meta:{changes:0}};row={data,revision:rev+1};return {meta:{changes:1}}}}}}}}
}
const url='https://test.invalid'
const call=async(env,action,user,invite='',host=false)=>{
 const req=new Request(url+'/api/club',{method:'POST',headers:{'x-table-user':user,'x-invite':invite,'x-admin':host?env.ADMIN_KEY:''},body:JSON.stringify(action)})
 const r=await app.fetch(req,env);return {status:r.status,data:await r.json()}
}
test('invite isolation, simultaneous last-seat bookings, invalidation',async()=>{
 const env={DB:mockDB(),ADMIN_KEY:c.uid()},owner=c.uid(),u=c.uid(),v=c.uid()
 const {data}=await call(env,{type:'save',event},owner,'',true)
 assert.equal((await call(env,{type:'load'},u)).status,403)
 assert.equal((await call(env,{type:'save',event},u,data.invite)).status,400)
 const results=await Promise.all([u,v].map((p,i)=>call(env,{type:'join',name:'測試'+i,code:'101'},p,data.invite)))
 assert.deepEqual(results.map(x=>x.status).sort(),[200,400])
 const s=(await call(env,{type:'load'},owner,'',true)).data
 assert.equal(s.events[0].people.length,1)
 const guest=await call(env,{type:'load'},c.uid(),data.invite)
 assert.equal(guest.data.invite,'');assert.deepEqual(guest.data.orders,[]);assert.deepEqual(guest.data.events[0].people,[{}])
 await call(env,{type:'invite'},owner,'',true)
 assert.equal((await call(env,{type:'load'},u,data.invite)).status,403)
})
async function receive(env,evt,valid=true){
 const body=JSON.stringify({events:evt?[evt]:[]})
 const sig=createHmac('sha256',env.LINE_CHANNEL_SECRET).update(body).digest('base64')
 const req=new Request(url+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':valid?sig:'invalid'},body})
 return app.fetch(req,env)
}
function lineEnv(){
 const sent=[]
 const env={DB:mockDB(),ADMIN_KEY:c.uid(),LINE_CHANNEL_SECRET:c.uid(),LINE_CHANNEL_ACCESS_TOKEN:c.uid(),LINE_ADMIN_USER_ID:'owner',LINE_GROUP_ID:'group',lineFetch:async(u,o)=>{
 if(u.includes('/member/')||u.includes('/profile/')){
  const userId=u.split('/').pop()
  return userId==='other'?new Response('{}',{status:404}):new Response(JSON.stringify({userId,displayName:'阿翔'}))
 }
 if(u.endsWith('/content'))return new Response(fs.readFileSync(process.env.TEST_RECEIPT))
 sent.push(JSON.parse(o.body).messages[0].text);return new Response('{}')
 }}
 return {env,sent}
}
test('signed LINE private messages, silent groups, profile lookup and postback idempotency',async()=>{
 const {env,sent}=lineEnv()
 await call(env,{type:'save',event},c.uid(),'',true)
 let evt={type:'message',source:{type:'group',groupId:'group',userId:'guest'},message:{type:'text',id:'m1',text:'報名 101 阿翔'},webhookEventId:'abc',replyToken:'reply'}
 assert.equal((await receive(env,null)).status,200)
 assert.equal((await receive(env,evt,false)).status,401)
 assert.equal((await receive(env,{...evt,source:{...evt.source,groupId:'other'}})).status,200)
 assert.equal(sent.length,0)
 await receive(env,evt)
 assert.equal(sent.length,0)
 const pm={...evt,type:'postback',source:{type:'user',userId:'guest'},postback:{data:'參加 101'}}
 await receive(env,pm);await receive(env,pm)
 assert.equal(sent.length,1);assert.match(sent[0],/阿翔/)
 await receive(env,{...evt,source:pm.source,webhookEventId:'new',message:{type:'text',text:'帳單'}})
 assert.match(sent[1],/入場費/)
})
// A text-only synthetic PDF with an explicit Unicode map, no real receipt, font file or network dependency.
function syntheticReceiptPDF(raw){
 const unique=[...new Set([' ',...[...raw].filter(c=>c!=='\n'&&c!==' ')])]
 const byte=n=>n.toString(16).padStart(2,'0')
 const codes=new Map(unique.map((c,i)=>[c,byte(i+32)]))
 assert.ok(unique.length<224)
 const cmap=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Test) /Ordering (Unicode) /Supplement 0 >> def','/CMapName /ReceiptText def','/CMapType 2 def','1 begincodespacerange','<00> <FF>','endcodespacerange',
  ...Array.from({length:Math.ceil(unique.length/100)},(_,i)=>{
    const group=unique.slice(i*100,(i+1)*100)
    return [group.length+' beginbfchar',...group.map(c=>'<'+codes.get(c)+'> <'+c.charCodeAt(0).toString(16).padStart(4,'0')+'>'),'endbfchar'].join('\n')
  }), 'endcmap','CMapName currentdict /CMap defineresource pop','end','end'].join('\n')
 const page=raw.split('\n').map((line,i)=>'BT /F1 10 Tf 50 '+(760-i*18)+' Td <'+[...line].map(c=>codes.get(c)).join('')+'> Tj ET').join('\n')
 const stream=value=>'<< /Length '+value.length+' >>\nstream\n'+value+'\nendstream'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 6 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 5 0 R >>',stream(cmap),stream(page)]
 let pdf='%PDF-1.4\n',offsets=[]
 for(let i=0;i<objects.length;i++){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n'}
 const xref=pdf.length
 pdf+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n ').join('\n')+'\ntrailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
 return new TextEncoder().encode(pdf)
}
test('legacy Node/LIFF private LINE help retains direct PDF import and can parse a synthetic receipt attachment',async()=>{
 const {env,sent}=lineEnv(),original=env.lineFetch,pdf=syntheticReceiptPDF(text),downloads=[]
 Object.assign(env,{NODE_SERVICE:true,LIFF_ID:'mock',LINE_LOGIN_CHANNEL_ID:'777',lineFetch:async(u,o)=>{
   if(u.endsWith('/content')){downloads.push(u);return new Response(pdf)}
   return original(u,o)
 }})
 const evt={type:'message',source:{type:'user',userId:'owner'},replyToken:'reply'}
 const talk=message=>receive(env,{...evt,message,webhookEventId:message.id})
 assert.equal((await talk({type:'text',text:'說明',id:'help'})).status,200)
 assert.match(sent.at(-1),/傳送 Uber Eats PDF 建立分帳/)
 assert.doesNotMatch(sent.at(-1),/不支援直接匯入|page=3/)
 assert.equal((await talk({type:'file',id:'bad',fileName:'receipt.png',fileSize:pdf.length})).status,200)
 assert.match(sent.at(-1),/請上傳 5 MB/)
 assert.equal(downloads.length,0)
 assert.equal((await talk({type:'file',id:'receipt',fileName:'receipt.pdf',fileSize:pdf.length})).status,200)
 assert.deepEqual(downloads,['https://api-data.line.me/v2/bot/message/receipt/content'])
 assert.match(sent.at(-1),/已整理/);assert.match(sent.at(-1),/382/)
 const info=(await call(env,{type:'load'},c.uid(),'',true)).data
 assert.equal(info.orders.length,1);assert.equal(info.orders[0].total,102400)
})
if(process.env.TEST_RECEIPT)test('binary PDF in private LINE message, PDF API, privacy and deduplication',async()=>{
 const {env,sent}=lineEnv()
 const evt={type:'message',source:{type:'user',userId:'owner'},message:{type:'file',id:'m2',fileName:'receipt.pdf',fileSize:32100},webhookEventId:'abc2',replyToken:'reply'}
 await receive(env,{...evt,webhookEventId:'abc-other',source:{type:'user',userId:'other'}})
 assert.match(sent.pop(),/邀請指令/)
 await receive(env,evt);await receive(env,{...evt,webhookEventId:'abc3'})
 assert.match(sent[0],/382/);assert.match(sent[1],/重複/)
 const result=await call(env,{type:'load'},c.uid(),'',true)
 assert.equal(result.data.orders.length,1);assert.equal(result.data.orders[0].total,102400)
 assert.ok(!JSON.stringify(result).includes('付款資料'))
 const res=await app.fetch(new Request(url+'/api/pdf',{method:'POST',headers:{'x-table-user':c.uid(),'x-admin':env.ADMIN_KEY},body:fs.readFileSync(process.env.TEST_RECEIPT)}),env)
 assert.equal((await res.json()).order.total,102400)
})
test('standalone single-file UI templates and simulated chat',async()=>{
 const html=fs.readFileSync('dist/tableday.html','utf8')
 const content=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
 const nodes=new Map(),values=new Map()
 const querySelector=k=>{if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}});return nodes.get(k)}
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 const ctx=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash:''},crypto:webcrypto,window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body')},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
 vm.runInContext(content,ctx)
 const exec=s=>vm.runInContext(s,ctx)
 assert.match(querySelector('#root').innerHTML,/今天有/)
 const version=JSON.parse(fs.readFileSync('package.json','utf8')).version
 assert.equal(exec('APP_VERSION'),version)
 const localBanner=()=>querySelector('#root').innerHTML
 assert.match(localBanner(),/本機試用資料 · 不會同步/)
 assert.match(localBanner(),/開啟正式站不會自動搬移試用資料/)
 assert.ok(localBanner().includes('v'+version))
 assert.match(localBanner(),/href="https:\/\/tableday\.xinyi-boardgame\.workers\.dev\/" target="_blank" rel="noopener noreferrer"/)
 exec('account()')
 assert.match(querySelector('#layer').innerHTML,/切換至本機空白帳本/)
 assert.doesNotMatch(querySelector('#layer').innerHTML,/切換至正式空間/)
 assert.match(querySelector('#layer').innerHTML,/開啟正式站不會自動搬移試用資料/)
 const oldDemo=values.get('tableday3:demo')
 await exec("action('switch')")
 assert.match(localBanner(),/本機空白帳本/)
 assert.match(localBanner(),/本機試用資料 · 不會同步/)
 assert.match(querySelector('#toast').textContent,/本機空白帳本（不會同步）/)
 assert.equal(values.get('tableday3:demo'),oldDemo)
 assert.equal(JSON.parse(values.get('tableday3:live')).events.length,0)
 exec('account()')
 assert.match(querySelector('#layer').innerHTML,/回到示範模式/)
 await exec("action('switch')")
 assert.match(localBanner(),/示範資料/)
 assert.match(localBanner(),/本機試用資料 · 不會同步/)
 exec("share('102')")
 assert.match(querySelector('#layer').innerHTML,/這不是正式報名邀請/)
 assert.match(querySelector('#layer').innerHTML,/本機試用資料，非正式報名邀請/)
 exec('close()')
 await exec("action('setup')")
 assert.match(querySelector('#layer').innerHTML,/Start-LINE.cmd/)
 assert.ok(!querySelector('#layer').innerHTML.includes('type="password"'))
 assert.throws(()=>exec("lineDetails('http://127.0.0.1:8789')"),/HTTPS/)
 exec("lineDetails('https://test.example.org/')")
 assert.match(querySelector('#layer').innerHTML,/https:\/\/test.example.org\/api\/line\/webhook/)
 assert.match(querySelector('#sharetext').dataset.sheet,/PUBLIC_URL=https:\/\/test.example.org/)
 exec("close()")
 for(let i=0;i<4;i++){exec('goto('+i+')');assert.ok(querySelector('#root').innerHTML.includes(['近期活動','場地使用','收費管理','外送分帳'][i])||i===1&&querySelector('#root').innerHTML.includes('場地時段'))}
 exec('edit();detail("102");openChat()')
 await exec('say("活動")')
 await exec('ingest(null,sampleText)')
 assert.match(querySelector('#layer').innerHTML,/382/)
 exec('goto(3)')
 assert.match(querySelector('#root').innerHTML,/1,024/)
 assert.match(querySelector('#root').innerHTML,/對應未連結會員/)
 await exec("ingest(null,sampleText.replace('巷口牛肉麵','測試餐廳'))")
 assert.match(querySelector('#layer').innerHTML,/確認會員對應/)
 exec("db.contacts=[{name:'小宇',id:'first001'},{name:'小宇',id:'other002'}];matchDiners(db.orders[0])")
 assert.match(querySelector('#layer').innerHTML,/同名多人/)
 assert.doesNotMatch(querySelector('#layer').innerHTML,/value="first001" selected/)
 exec("db.dinerAliases=[{id:'test',name:'小宇',member:'other002',display:'小宇'}];matchDiners(db.orders[0])")
 assert.match(querySelector('#layer').innerHTML,/value="other002" selected/)
 assert.match(querySelector('#layer').innerHTML,/已記住/)
 exec("db.dinerAliases=[];db.contacts.pop();matchDiners(db.orders[0])")
 assert.match(querySelector('#layer').innerHTML,/value="first001" selected/)
 exec("close()")
 await exec("action('asFriend')")
 assert.equal(exec('db.admin'),false)
 assert.ok(!querySelector('#root').innerHTML.includes('新增活動'))
 assert.ok(querySelector('#root').innerHTML.includes('申請開團'))
 exec('goto(2)');assert.match(querySelector('#root').innerHTML,/上月盈餘/);assert.ok(querySelector('#root').innerHTML.includes('衛生紙'))
 assert.ok(!querySelector('#root').innerHTML.includes('新增支出'))
 exec('goto(3)');assert.ok(querySelector('#root').innerHTML.includes('手動新增'))
 exec('openChat()');assert.ok(!querySelector('#layer').innerHTML.includes('382'))
 await exec('say("參加 104")')
 exec('detail("104")');assert.match(querySelector('#layer').innerHTML,/參加人數/)
 assert.match(querySelector('#layer').innerHTML,/小晴/)
 exec('goto(5)');assert.ok(querySelector('#root').innerHTML.includes('我已付款'))
 exec("switchPerson(2);goto(4)");assert.ok(querySelector('#root').innerHTML.includes('承接開團'))
 exec('edit()');assert.match(querySelector('#layer').innerHTML,/直接發布活動/)
 exec('close();goto(2)');assert.match(querySelector('#root').innerHTML,/全月付款紀錄/)
 assert.ok(!querySelector('#root').innerHTML.includes('data-pay='))
 const own=await exec("update({type:'acceptRequest',id:db.proposals.find(x=>x.state==='pending').id})")
 exec('detail('+JSON.stringify(own)+')');assert.match(querySelector('#layer').innerHTML,/候補名單/)
 assert.match(querySelector('#layer').innerHTML,/編輯/)
 assert.ok(!querySelector('#layer').innerHTML.includes('data-pay='))
 exec('switchPerson(1);detail("105")')
 const partyHtml=querySelector('#layer').innerHTML
 assert.equal(partyHtml.match(/name="count"/g).length,1)
 assert.doesNotMatch(partyHtml,/額外同行人數|name="extra"/)
 assert.match(partyHtml,/data-step="-1"/)
 assert.match(partyHtml,/data-step="1"/)
 assert.match(partyHtml,/value="1" required/)
 exec(`const nodesParty={},partyTest={max:'6',value:'1',dataset:{party:'10000'},closest:()=>({querySelector:k=>nodesParty[k]??={}})};syncParty(partyTest,1)`)
 assert.equal(exec('partyTest.value'),2)
 assert.equal(exec("nodesParty['[data-total]'].textContent"),'$200')
 exec("partyTest.value='6';syncParty(partyTest,1)")
 assert.equal(exec('partyTest.value'),6)
 exec('switchPerson(0);detail("103")');assert.match(querySelector('#layer').innerHTML,/加入候補/)
 
 exec("switchPerson(-1);reviewPane='members';goto(4)");assert.ok(querySelector('#root').innerHTML.includes('權限說明'))
 // In a browser, form.id is the hidden input when a field is named "id".
 ctx.FormData=class{constructor(f){this.f=f}*[Symbol.iterator](){yield* Object.entries(this.f.values)}}
 const send=(id,values)=>{ctx.testForm={id:{value:values.id},getAttribute:()=>id,dataset:{},values};return exec('submit(testForm)')}
 await send('expenseForm',{id:'',date:c.day(),category:'場地費',label:'回歸測試支出',amount:'12'})
 assert.ok(exec("db.reports[day().slice(0,7)].expenses.some(x=>x.label==='回歸測試支出'&&x.amount===1200)"))
 const claim=exec("db.claims.find(x=>x.state==='pending').id")
 await send('decisionForm',{kind:'claim',id:claim,decision:'approved'})
 assert.equal(exec("db.claims.find(x=>x.id==="+JSON.stringify(claim)+").state"),'approved')
 exec('goto(6)');const tree=querySelector('#root').innerHTML
 assert.equal(tree.match(/class="ornament /g).length,6);assert.equal(tree.match(/class="gift"/g).length,1);assert.match(tree,/願望清單/)
 await send('grantForm',{id:exec("db.wishes[0].id"),date:c.day(),label:'測試禮物',amount:'100'})
 assert.equal(querySelector('#root').innerHTML.match(/class="gift"/g).length,2)
 exec('switchPerson(1)')
 await send('wishForm',{id:'',cat:'2',title:'<b>第三張</b>',note:'',amount:''})
 exec('goto(6)')
 assert.match(querySelector('#root').innerHTML,/&lt;b&gt;第三張/);assert.doesNotMatch(querySelector('#root').innerHTML,/<b>第三張|data-act="grantWish|data-act="wish"/)
})

test('ten minute venue slots, member proposals and conflict on second approval',()=>{
 const s=c.seedProfiles(c.fresh()), prop={...event,cap:8}
 assert.throws(()=>c.apply(s,{type:'propose',event:{...prop,start:'14:03'}},'sim-0',false),/10 分鐘/)
 assert.throws(()=>c.apply(s,{type:'save',event:prop},'sim-0',false),/權限/)
 const id=c.apply(s,{type:'propose',event:prop},'sim-0',false)
 const id2=c.apply(s,{type:'propose',event:prop},'sim-2',false)
 assert.equal(s.events.length,0)
 assert.equal(c.view(s,'sim-1',false).proposals.length,0)
 const approve={type:'review',kind:'proposal',id,decision:'approved'}
 assert.throws(()=>c.apply(s,approve,'sim-1',false),/權限/)
 assert.throws(()=>c.apply(s,{...approve,id:id2},'sim-2',false),/權限/)
 c.apply(s,{type:'acceptRequest',id},'sim-2',false)
 assert.equal(s.events.length,1)
 assert.equal(s.events[0].place,'信義桌遊小屋')
 assert.throws(()=>c.apply(s,{...approve,id:id2}),/重疊/)
 assert.throws(()=>c.apply(s,approve),/已處理/)
 c.apply(s,{...approve,id:id2,decision:'rejected',reason:'時段已滿'})
 assert.equal(s.proposals[0].reason,'時段已滿')
})
test('extra guests occupy seats, follow payer and lock during the approval process',()=>{
 const s=c.seedProfiles(c.fresh())
 c.apply(s,{type:'save',event:{...event,cap:4}})
 const run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
 run({type:'join',code:'101',name:'冒用',extra:2,arrival:'14:10',departure:'17:50',memo:'先回家'})
 let e=s.events[0],p=e.people[0]
 assert.equal(c.seats(e),3);assert.equal(p.name,'小晴')
 assert.throws(()=>run({type:'join',code:'101',extra:1},1),/名額/)
 assert.throws(()=>run({type:'join',code:'101'}),/已經/)
 assert.throws(()=>run({type:'attend',code:'101',departure:'14:00',arrival:'14:20'}),/離開時間/)
 assert.equal(c.view(s,'sim-1',false).events[0].people[0].memo,undefined)
 assert.equal(c.view(s,'sim-1',false).bills.length,0)
 assert.equal(c.view(s,'sim-0',false).bills[0].amount,30000)
 const claim={type:'claim',method:'轉帳',ref:p.id,memo:'12345'}
 assert.throws(()=>run(claim,1),/不屬/)
 assert.throws(()=>run({...claim,amount:1}),/金額/)
 const id=run(claim)
 assert.throws(()=>run(claim),/已送審/)
 assert.throws(()=>run({type:'attend',code:'101',extra:1}),/核銷/)
 assert.throws(()=>run({type:'leave',code:'101'}),/核銷/)
 assert.equal(p.paid,false)
 assert.equal(c.monthReport(s,e.date.slice(0,7)).paid,0)
 const approve={type:'review',kind:'claim',id,decision:'approved'}
 assert.throws(()=>run(approve,2),/權限/)
 c.apply(s,{type:'role',id:s.members[0].id,role:'super'})
 assert.throws(()=>run(approve),/權限/)
 assert.throws(()=>run(approve,1),/權限/)
  c.apply(s,approve)
 assert.equal(p.paid,true)
 assert.equal(c.monthReport(s,e.date.slice(0,7)).paid,30000)
 assert.throws(()=>run(approve,1),/已處理/)
})
test('private DM companion adjustment, rejection, resubmission, cancellation and role revocation',()=>{
 const s=c.seedProfiles(c.fresh());c.apply(s,{type:'save',event:{...event,cap:8}})
 const say=(cmd,i=0)=>c.bot(s,cmd,'sim-'+i)
 say('參加 101 +2');say('同行 101 +3');assert.equal(c.seats(s.events[0]),4)
 say('到離 101 14:10 17:20 一起來')
 assert.match(say('我的活動'),/一起來/)
 const number=c.ref(s.events[0].people[0].id)
 say('申請核銷 '+number+' 現金')
 const one=s.claims[0]
 c.bot(s,'退回 '+c.ref(one.id)+' 還沒收到','host','',true)
 assert.match(say('我的申請'),/還沒收到/)
 say('申請核銷 '+number+' 轉帳')
 const two=s.claims[0]
 c.apply(s,{type:'role',id:s.members[1].id,role:'member'})
 assert.throws(()=>say('核准 '+c.ref(two.id),1))
 c.apply(s,{type:'review',kind:'claim',id:two.id,decision:'withdrawn'},'sim-0',false)
 say('取消 101')
 assert.equal(c.seats(s.events[0]),0)
})
test('club spending is read-only for all non-owners with exact allocations and drill-down',()=>{
 const s=c.seedProfiles(c.fresh()),month=event.date.slice(0,7)
 c.apply(s,{type:'save',event:{...event,fee:10100}})
 c.apply(s,{type:'add',code:'101',name:'客人'})
 c.apply(s,{type:'pay',person:s.events[0].people[0].id,code:'101',state:'paid'})
 const expense={type:'expense',date:event.date,cat:2,label:'衛生紙（六入）',amount:20000}
 for(const m of s.members)assert.throws(()=>c.apply(s,expense,m.user,false),/權限/)
 const id=c.apply(s,expense),report=c.view(s,'sim-0',false).reports[month]
 assert.equal(report.paid,10100);assert.equal(report.spent,20000)
 assert.deepEqual(report.ratios,[50,30,20])
 assert.equal(report.cats.reduce((s,t)=>s+t.plan,0),0)
 assert.equal(report.cats[2].spent,20000)
 assert.match(c.bot(s,'收支 '+month,'sim-0'),/衛生紙/)
 assert.throws(()=>c.apply(s,{type:'ratios',month,ratios:[60,30,20]}),/100%/)
 c.apply(s,{type:'ratios',month,ratios:[60,20,20]})
 c.apply(s,{...expense,id,amount:19900})
 assert.equal(c.monthReport(s,month).spent,19900)
 c.apply(s,{type:'deleteExpense',id});assert.equal(c.monthReport(s,month).spent,0)
})
test('friend creates food bill, maps a diner to the correct account, staff reconciles separately',()=>{
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
 const orderId=run({type:'receipt',text})
 const link={type:'linkFood',orderId,name:'小宇',member:s.members[2].id}
 assert.throws(()=>run(link,1),/權限/)
 run(link)
 assert.equal(c.view(s,'sim-2',false).orders.length,0)
 const r=c.view(s,'sim-2',false).bills[0]
 assert.equal(r.amount,38200)
 assert.equal(c.view(s,'sim-1',false).bills.length,0)
 const id=run({type:'claim',ref:r.ref,method:'現金'},2)
 assert.throws(()=>run({type:'foodPaid',orderId,on:true,name:'小宇'}),/權限/)
 assert.throws(()=>run({type:'method',orderId,method:'ratio'}),/核銷/)
 assert.throws(()=>run({type:'review',kind:'claim',id,decision:'approved'},2),/權限/)
  c.apply(s,{type:'review',kind:'claim',id,decision:'approved'})
 assert.equal(c.view(s,'sim-2',false).bills[0].paid,true)
 assert.equal(c.monthReport(s,'2026-12').paid,0)
})
test('verified LIFF identity is shared with the private bot and browser claims cannot forge identity',async()=>{
 const {env}=lineEnv()
 const {data}=await call(env,{type:'save',event},c.uid(),'',true)
 const id='U'+c.uid(),sdk=env.lineFetch
 Object.assign(env,{NODE_SERVICE:true,LIFF_ID:'test',LINE_LOGIN_CHANNEL_ID:'777',lineFetch:async(u,options)=>{
 if(!u.endsWith('/verify'))return sdk(u,options)
 if(options.body.get('id_token')!=='verified')return new Response('{}',{status:400})
 return new Response(JSON.stringify({name:'阿翔',sub:id,iss:'https://access.line.me',aud:'777',exp:Date.now()/1000+600}))
 }})
 const load=async value=>app.fetch(new Request(url+'/api/club',{method:'POST',headers:{'x-table-user':c.uid(),'x-line-id-token':value,'x-invite':data.invite},body:JSON.stringify({type:'load',role:'owner'})}),env)
 assert.equal((await load('bad')).status,400)
 assert.equal((await (await load('verified')).json()).me.role,'member')
 await receive(env,{type:'message',source:{type:'user',userId:id},message:{type:'text',id:'1',text:'參加 101'},webhookEventId:'a1',replyToken:'x'})
 const v=await (await load('verified')).json()
 assert.equal(v.events[0].people[0].mine,true)
 assert.equal(v.me.name,'阿翔')
 assert.equal(v.bills.length,1)
 assert.ok(!JSON.stringify(v).includes(id))
})

test('isolated test account ignores unlisted users, attachments, groups and unsigned calls',async()=>{
 const {env,sent}=lineEnv(),tester='U'+c.uid(),other='U'+c.uid(),owner=c.uid()
 Object.assign(env,{NODE_SERVICE:true,LINE_TEST_USER_ID:tester,LINE_ADMIN_USER_ID:tester})
 const {data}=await call(env,{type:'save',event:{...event,cap:3}},owner,'',true)
 assert.equal(data.lineTest,true)
 assert.equal((await call(env,{type:'load'},c.uid(),data.invite)).status,403)
 const sdk=env.lineFetch,network=[]
 env.lineFetch=async(u,opts)=>{
  network.push(u)
  if(u.endsWith('/verify'))return new Response(JSON.stringify({name:'阿翔',sub:opts.body.get('id_token')==='self'?tester:other,iss:'https://access.line.me',aud:'777',exp:Date.now()/1000+600}))
  return sdk(u,opts)
 }
 const evt={type:'message',source:{type:'user',userId:tester},message:{type:'text',text:'我要報名 101+2'},webhookEventId:'one',replyToken:'reply'}
 assert.equal((await receive(env,null)).status,200)
 assert.equal((await receive(env,evt,false)).status,401)
 await receive(env,{...evt,source:{type:'group',groupId:'group',userId:tester}})
 await receive(env,{...evt,source:{type:'user',userId:other},message:{type:'file',fileName:'unknown.pdf',fileSize:83,id:'no'}})
 await receive(env,{...evt,source:{type:'user',userId:other},message:{type:'text',text:'加入 '+data.invite}})
 assert.equal(network.length,0)
 await receive(env,evt);await receive(env,evt)
 assert.equal(sent.length,1);assert.match(sent[0],/單人測試/);assert.match(sent[0],/300/)
 const info=(await call(env,{type:'load'},owner,'',true)).data
 assert.equal(info.members.length,1);assert.equal(info.members[0].role,'member')
 assert.equal(info.events[0].headcount,3)
 Object.assign(env,{LIFF_ID:'mock',LINE_LOGIN_CHANNEL_ID:'777'})
 const load=value=>app.fetch(new Request(url+'/api/club',{method:'POST',headers:{'x-table-user':c.uid(),'x-line-id-token':value,'x-invite':data.invite},body:JSON.stringify({type:'load'})}),env)
 assert.equal((await load('other')).status,403)
 const web=await (await load('self')).json()
 assert.equal(web.bills.length,1);assert.equal(web.bills[0].amount,30000)
})
test('LINE quick reply selects only a feasible party size and shows the correct amount',()=>{
 const s=c.seedProfiles(c.fresh()),user='sim-0'
 c.apply(s,{type:'save',event:{...event,cap:3}})
 const choose=c.quick(s,user,false,'活動').find(q=>q[0]==='參加 #101')
 assert.equal(choose[1],'選擇人數 101')
 assert.match(c.bot(s,choose[1],user),/最多再帶 2 人/)
 const opts=c.quick(s,user,false,choose[1]).filter(q=>q[1].startsWith('參加 '))
 assert.deepEqual(opts.map(pair=>pair[1]),['參加 101 +0','參加 101 +1','參加 101 +2'])
 assert.match(opts[2][0],/300/)
 c.bot(s,opts[2][1],user)
 assert.equal(c.seats(s.events[0]),3)
 assert.equal(c.status(s.events[0]),'已額滿')
 assert.equal(c.quick(s,'sim-1',false,choose[1]).some(q=>q[1].startsWith('參加 ')),false)
 assert.throws(()=>c.apply(s,{type:'attend',code:'101',extra:0,arrival:'14:03'},user,false),/10 分鐘/)
 assert.equal(c.seats(s.events[0]),3)
 c.bot(s,'同行 101 +0',user)
 assert.equal(c.seats(s.events[0]),1)
 assert.equal(c.view(s,user,false).bills[0].amount,10000)
})

test('three roles: direct publishing, own-event management, request acceptance, payment access',()=>{
  const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
  assert.deepEqual(Object.keys(c.roles),['member','super','owner'])
  const date=c.plus(c.day(),5),e={...event,date,cap:3}
  assert.throws(()=>run({type:'save',event:e}),/權限/)
  const code=run({type:'save',event:{...e,fee:1}},2)
  assert.equal(s.events[0].author,s.members[2].id)
  assert.equal(s.events[0].fee,10000)
  assert.equal(c.view(s,'sim-2',false).events[0].manage,true)
  assert.equal(c.view(s,'sim-3',false).events[0].manage,false)
  assert.throws(()=>run({type:'save',event:{...e,code,start:'15:00'}},3),/只能管理/)
  run({type:'save',event:{...e,code,start:'15:00',fee:0}},2)
  assert.equal(s.events[0].start,'15:00')
  assert.equal(s.events[0].fee,10000)
  const p=run({type:'propose',event:{...e,date:c.plus(date,1)}})
  assert.equal(c.view(s,'sim-3',false).proposals.length,1)
  assert.throws(()=>run({type:'acceptRequest',id:p}),/權限/)
  assert.throws(()=>run({type:'review',kind:'proposal',id:p,decision:'approved'},3),/權限/)
  const accepted=run({type:'acceptRequest',id:p},3)
  assert.equal(s.events.find(x=>x.code===accepted).author,s.members[3].id)
  assert.throws(()=>run({type:'acceptRequest',id:p},2),/已處理/)
  run({type:'join',code})
  const person=s.events[0].people[0].id
  const claim=run({type:'claim',ref:person,method:'現金'})
  assert.equal(c.view(s,'sim-3',false).paymentRecords[0].state,'待核銷')
  assert.equal(c.view(s,'sim-0',false).paymentRecords.length,0)
  assert.throws(()=>run({type:'pay',code,person,state:'paid'},2),/權限/)
  assert.throws(()=>run({type:'review',kind:'claim',id:claim,decision:'approved'},2),/權限/)
  assert.equal(c.view(s,'sim-3',false).claims.length,0)
  c.apply(s,{type:'review',kind:'claim',id:claim,decision:'approved'})
  assert.equal(c.view(s,'sim-3',false).paymentRecords[0].state,'已收費')
  assert.throws(()=>c.apply(s,{type:'role',id:s.members[0].id,role:'owner'}),/無效/)
  c.apply(s,{type:'role',id:s.members[2].id,role:'member'})
  assert.throws(()=>run({type:'cancelEvent',code},2),/權限/)
})
test('waitlist privacy, order, capacity and authorization',()=>{
  const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
  const code=run({type:'save',event:{...event,cap:2}},2),e=s.events[0]
  run({type:'join',code,extra:1})
  run({type:'waitlist',code},1)
  run({type:'waitlist',code,extra:1},3)
  assert.throws(()=>run({type:'waitlist',code},1),/已經/)
  assert.equal(c.view(s,'sim-1',false).events[0].waitlist.length,1)
  assert.equal(c.view(s,'sim-0',false).events[0].waitlist.length,0)
  const id=e.waitlist[1].id
  assert.throws(()=>run({type:'waitMove',code,person:id,direction:-1},3),/權限/)
  run({type:'waitMove',code,person:id,direction:-1},2)
  assert.equal(e.waitlist[0].id,id)
  assert.throws(()=>run({type:'waitApprove',code,person:id},2),/名額/)
  run({type:'leave',code})
  run({type:'waitApprove',code,person:id},2)
  assert.equal(c.seats(e),2)
  assert.equal(c.view(s,'sim-3',false).bills[0].amount,20000)
  run({type:'waitRemove',code,person:e.waitlist[0].id},2)
  assert.equal(e.waitlist.length,0)
})
test('legacy staff migration is least privilege; single master',()=>{
 const s=c.fresh()
 for(const role of ['member','manager','cashier','planner','owner'])s.members.push({id:c.uid(),name:role,user:role,role})
 c.upgrade(s)
 assert.deepEqual(s.members.map(m=>m.role),['member','super','member','member','member'])
 assert.equal(c.view(s,'owner',false).me.role,'member')
 assert.equal(c.view(s,'host',true).me.role,'owner')
})

test('HTTP authorization uses stored role, not client supplied identity or author',async()=>{
 const env={DB:mockDB(),ADMIN_KEY:c.uid()},host=c.uid(),a=c.uid(),b=c.uid()
 const {data}=await call(env,{type:'load'},host,'',true)
 const inv=data.invite
 const pa=await call(env,{type:'profile',name:'超級候選',role:'owner'},a,inv)
 const pb=await call(env,{type:'profile',name:'一般玩家'},b,inv)
 assert.equal(pa.data.me.role,'member')
 assert.equal((await call(env,{type:'role',id:pa.data.me.id,role:'super'},a,inv)).status,400)
 assert.equal((await call(env,{type:'role',id:pa.data.me.id,role:'super'},host,'',true)).status,200)
 assert.equal((await call(env,{type:'save',event,role:'owner'},b,inv)).status,400)
 const published=await call(env,{type:'save',event:{...event,author:pb.data.me.id,fee:0}},a,inv)
 assert.equal(published.status,200)
 assert.equal(published.data.events[0].author,pa.data.me.id)
 assert.equal(published.data.events[0].fee,10000)
 const code=published.data.result
 assert.equal((await call(env,{type:'cancelEvent',code,admin:true},b,inv)).status,400)
 assert.equal((await call(env,{type:'join',code},b,inv)).status,200)
 assert.equal((await call(env,{type:'load'},a,inv)).data.paymentRecords.length,1)
 assert.equal((await call(env,{type:'load'},b,inv)).data.paymentRecords.length,0)
 await call(env,{type:'role',id:pa.data.me.id,role:'member'},host,'',true)
 assert.equal((await call(env,{type:'cancelEvent',code},a,inv)).status,400)
})

test('public budget uses prior gross receipts across years, including an idle month',()=>{
 const s=c.seedProfiles(c.fresh()),month='2027-01'
 function paidEvent(date,fee){
   const code=c.apply(s,{type:'save',event:{...event,date,fee}})
   c.apply(s,{type:'add',code,name:'測試'})
   const person=s.events.at(-1).people[0].id
   c.apply(s,{type:'pay',code,person,state:'paid'})
 }
 paidEvent('2026-12-31',10100)
 c.apply(s,{type:'expense',date:'2026-12-02',cat:0,label:'電費',amount:8000})
 const read=()=>c.view(s,'sim-0',false).reports[month]
 const initial=read()
 assert.equal(initial.previousNet,2100)
 assert.equal(initial.budget,10100)
 assert.equal(initial.net,0)
 const plans=r=>r.cats.map(x=>x.plan)
 assert.deepEqual(plans(initial),[5100,3000,2000])
 paidEvent('2027-01-01',50000)
 c.apply(s,{type:'expense',date:'2027-01-02',cat:1,label:'桌遊',amount:60000})
 assert.equal(read().net,-10000)
 assert.deepEqual(plans(read()),plans(initial))
 assert.equal(read().cats[1].spent,60000)
 c.apply(s,{type:'ratios',month,ratios:[20,40,40]})
 assert.deepEqual(plans(read()),[2000,4100,4000])
 assert.match(c.bot(s,'收支 '+month,'sim-0'),/上月盈餘 .*21.*本月預算 .*101/s)
 const feb=c.view(s,'sim-0',false).reports['2027-02']
 assert.equal(feb.previousNet,-10000)
 assert.equal(feb.budget,50000)
})

test('batch receipt mapping is private, atomic and protects existing links',()=>{
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
 const orderId=run({type:'receipt',text})
 const rows=c.shares(s.orders[0])
 const assignments=rows.slice(0,2).map(({name,amount},i)=>({name,amount,member:s.members[i+1].id}))
 const action={type:'linkDiners',orderId,assignments}
 assert.throws(()=>run(action,2),/權限/)
 for(const invalid of [{member:'missing'},{amount:-1},{name:rows[0].name,amount:rows[0].amount}]){
   assert.throws(()=>run({...action,assignments:[assignments[0],{...assignments[1],...invalid}]}))
   assert.equal(s.orders[0].links?.length||0,0)
 }
 run(action)
 assert.throws(()=>run(action),/分帳已變更/)
 assert.equal(s.orders[0].links.length,2)
 assignments.forEach(({amount},i)=>assert.deepEqual(c.view(s,'sim-'+(i+1),false).bills.map(b=>b.amount),[amount]))
 assert.equal(c.view(s,'sim-3',false).bills.length,0)
 assert.equal(c.suggestedMembers('Ａ B',[{name:'ab'}]).length,1)
 assert.equal(c.suggestedMembers('小宇',[{name:'小宇'},{name:'小 宇'}]).length,2)
 assert.equal(c.suggestedMembers('小宇',[]).length,0)
})

test('saved receipt names survive reload, stay private and support correction and forgetting',()=>{
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false)
 const orderId=run({type:'receipt',text}),[r,t]=c.shares(s.orders[0])
 const member=s.members[1].id,other=s.members[2].id
 const link={type:'linkFood',orderId,name:r.name,member,remember:true}
 run(link)
 const list=()=>c.view(JSON.parse(JSON.stringify(s)),'sim-0',false).dinerAliases
 const saved=c.dinerAlias(list(),' '+r.name+' ')
 assert.equal(saved.member,member)
 assert.deepEqual(c.view(s,'sim-1',false).dinerAliases,[])
 assert.deepEqual(c.view(s,'host',true).dinerAliases,[])
 run({type:'forgetDiner',id:saved.id},1)
 run({...link,member:other,remember:false})
 assert.equal(list()[0].member,member)
 run({...link,member:other})
 assert.equal(list().length,1)
 assert.equal(list()[0].member,other)
 run({type:'linkDiners',orderId,remember:true,assignments:[{name:t.name,amount:t.amount,member}]})
 assert.equal(list().length,2)
 run({type:'forgetDiner',id:saved.id})
 assert.equal(list().length,1)
 assert.equal(s.orders[0].links.length,2)
 c.apply(s,link)
 assert.equal(c.view(s,'host',true).dinerAliases[0].member,member)
 assert.equal(c.dinerAlias(list(),r.name),undefined)
})
test('LINE binding keeps the original membership and seats, direct sign-in requires membership',async()=>{
 const {env}=lineEnv(),web=c.uid(),host=c.uid(),sub='U'+c.uid()
 const {invite}=(await call(env,{type:'save',event},host,'',true)).data
 const old=(await call(env,{type:'join',code:'101',name:'舊會員'},web,invite)).data
 assert.ok(old.me.id)
 env.NODE_SERVICE=true
 env.LINE_LOGIN_CHANNEL_ID='777'
 assert.equal((await call(env,{type:'load'},web,invite)).status,503)
 env.LIFF_ID='777-test'
 env.lineFetch=async(_,o)=>Response.json({name:'顯示名稱',sub,iss:'https://access.line.me',aud:'777',exp:Date.now()/1000+(o.body.get('id_token')==='expired'?-60:600)})
 async function login(key,device=web,body={type:'load'},token='token'){
   const res=await app.fetch(new Request(url+'/api/club',{method:'POST',headers:{'x-table-user':device,'x-invite':key,'x-line-id-token':token,'x-admin':env.ADMIN_KEY},body:JSON.stringify(body)}),env)
   return {status:res.status,...await res.json()}
 }
 assert.equal((await login('')).status,403)
 assert.equal((await login(invite,web,undefined,'expired')).status,400)
 const preview=await login(invite)
 assert.equal(preview.pendingLink.id,old.me.id)
 assert.equal(preview.events,undefined)
 assert.equal((await login(invite,web,{type:'bindLine',member:c.uid()})).status,400)
 const bound=await login(invite,web,{type:'bindLine',member:old.me.id})
 assert.equal(bound.me.kind,'line')
 assert.equal(bound.me.id,old.me.id)
 assert.equal(bound.me.name,'顯示名稱')
 assert.equal(bound.events[0].people[0].mine,true)
 assert.deepEqual(bound.bills.map(b=>b.ref),old.bills.map(b=>b.ref))
 assert.equal((await login(invite,web,{type:'bindLine',member:old.me.id})).status,400)
 await call(env,{type:'invite'},host,'',true)
 assert.equal((await login(invite)).status,403)
 const next=await login('',c.uid())
 assert.equal(next.admin,false)
 assert.equal(next.me.id,old.me.id)
 assert.equal((await call(env,{type:'load'},host,'',true)).data.members.length,1)
})

test('LINE browser sign-in restores the event, handles cancellation and keeps tokens out of storage',async()=>{
 const shell=await (await app.fetch(new Request(url+'/'),{})).text()
 const script=shell.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
 const values=new Map(),invite=c.uid(),origin=new URL(url).origin
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 async function visit(hash,search,logged=false){
   const nodes={},out={}
   const querySelector=k=>nodes[k]??={innerHTML:'',classList:{add(){},remove(){}},dataset:{},focus(){},scrollIntoView(){}}
   const liff={init:async()=>{},isInClient:()=>false,isLoggedIn:()=>logged,login:v=>out.redirect=v.redirectUri,getIDToken:()=>logged?'mock-private-token':null}
   const fetch=async(path,o)=>{
     if(path==='/api/line/config')return Response.json({liffId:'test'})
     out.headers=o.headers
     return Response.json({pendingLink:{id:c.uid(),name:'小宇',lineName:'阿翔'}})
   }
   const ctx=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash,search,origin},history:{replaceState:(_,__,p)=>out.path=p},crypto:webcrypto,fetch,window:{liff,addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body')},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
   await vm.runInContext(script,ctx)
   out.html=querySelector('#root').innerHTML
   return out
 }
 const hash='#invite='+invite+'&event=101'
 assert.equal((await visit(hash,'')).redirect,origin+'/')
 const denied=await visit('','?error=access_denied&state=xyz')
 assert.match(denied.html,/取消 LINE 授權/)
 assert.equal(denied.headers,undefined)
 assert.equal(denied.path,'/'+hash)
 await visit(hash,'')
 const accepted=await visit('','?code=abc&state=xyz',true)
 assert.equal(accepted.path,'/'+hash)
 assert.equal(accepted.headers['X-Invite'],invite)
 assert.equal(accepted.headers['X-Line-ID-Token'],'mock-private-token')
 assert.match(accepted.html,/確認綁定/)
 assert.ok(!JSON.stringify([...values]).includes('mock-private-token'))
})

// Handoff acceptance case: sessions of 100 and 200 plus 145 of food, 445 in total.
function owing(){
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false),own=a=>c.apply(s,a)
 own({type:'save',event:{...event,cap:6}})
 own({type:'save',event:{...event,cap:6,start:'18:00',end:'20:00'}})
 run({type:'join',code:'101'});run({type:'join',code:'102',extra:1});run({type:'join',code:'101'},1)
 const orderId=own({type:'manual',order:{shop:'便當店',date:c.day(),clock:'12:00',items:[{name:'晴',label:'便當',qty:1,amount:14500},{name:'路人',label:'湯',qty:1,amount:5000}],fees:[]}})
 own({type:'linkFood',orderId,name:'晴',member:s.members[0].id})
 const mine=(i=0)=>c.view(s,'sim-'+i,false),host=()=>c.view(s,'host',true)
 return {s,run,own,orderId,mine,host,ids:s.members.map(m=>m.id),bill:n=>mine().bills.find(b=>b.amount===n)}
}
const pick=b=>({ref:b.ref,amount:b.amount})
test('the website always shows the member own combined unpaid balance, before a manual reminder',async()=>{
 const {s,run,own,mine,ids,bill}=owing()
 const html=fs.readFileSync('dist/tableday.html','utf8'),content=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
 const nodes=new Map(),values=new Map()
 const querySelector=k=>{if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}});return nodes.get(k)}
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 const ctx=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash:''},crypto:webcrypto,window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body')},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
 vm.runInContext(content,ctx)
 const exec=code=>vm.runInContext(code,ctx),updatePage=(i=0,p=0)=>{
   exec('raw='+JSON.stringify(s)+';asFriend=true;who='+i+';db=C.view(raw,activeUser(),false);goto('+p+')')
   return exec('reminderBanner()')
 }
 assert.equal(mine().reminder,null)
 assert.match(updatePage(),/你有 3 筆款項待付/)
 assert.match(querySelector('#root').innerHTML,/\$445/)
 assert.match(querySelector('#root').innerHTML,/便當店/)
 assert.match(updatePage(1),/你有 1 筆款項待付/)
 assert.doesNotMatch(updatePage(1),/便當店|\$445/)
 const pending=run({type:'claim',...pick(bill(20000)),method:'轉帳'})
 own({type:'remind',members:[ids[0]]})
 assert.match(updatePage(),/你有 2 筆款項待付/)
 assert.match(updatePage(),/\$245/)
 assert.match(updatePage(),/最近屋主提醒/)
 // A withdrawn claim becomes due again even if it wasn't included in the last manual reminder.
 run({type:'review',kind:'claim',id:pending,decision:'withdrawn'})
 assert.match(updatePage(0,5),/你有 3 筆款項待付/)
 assert.match(querySelector('#root').innerHTML,/data-act="claimMany"/)
 await exec("action('claimMany')")
 assert.equal((querySelector('#layer').innerHTML.match(/data-pick value=/g)||[]).length,3)
 assert.match(querySelector('#layer').innerHTML,/\$445/)
 run({type:'claimMany',items:mine().bills.map(pick),method:'現金'})
 assert.equal(updatePage(),'')
 own({type:'approveClaims',ids:s.claims.filter(c=>c.state==='pending').map(c=>c.id)})
 assert.equal(updatePage(0,5),'')
})
test('legacy diner references isolate members and preserve paid records and amounts',()=>{
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false),own=a=>c.apply(s,a)
 const names=['甲','乙','丙'],amounts=[12300,45600,78900],orderId=own({type:'manual',order:{date:c.day(),shop:'舊版測試餐廳',fees:[],items:names.map((name,i)=>({name,label:'餐',qty:1,amount:amounts[i]}))}})
 const o=s.orders[0],mine=i=>c.bills(s,s.members[i])
 names.forEach((name,i)=>own({type:'linkFood',orderId,name,member:s.members[i].id}))
 const pending=run({type:'claim',...pick(mine(0)[0]),method:'現金'},0),approved=run({type:'claim',...pick(mine(2)[0]),method:'現金'},2)
 own({type:'approveClaims',ids:[approved]})
 own({type:'remind',members:[s.members[1].id]})
 // Earlier ledger format used the same order reference for every linked diner.
 for(const l of o.links)delete l.id
 for(const claim of s.claims)claim.ref=orderId
 s.reminders[0].refs=[orderId]
 const original=structuredClone(s)
 const paidHistory=structuredClone(s.claims.find(x=>x.id===approved))
 c.upgrade(s);c.upgrade(original)
 assert.deepEqual(s.orders,original.orders,'generated references remain stable on separate read-only loads')
 assert.ok(o.links[0].id&&o.links[1].id&&o.links[0].id!==o.links[1].id)
 assert.equal(o.links[2].id,undefined,'do not change paid links')
 assert.equal(s.claims.find(x=>x.id===pending).ref,o.links[0].id)
 assert.deepEqual(s.claims.find(x=>x.id===approved),paidHistory,'do not rewrite approved claims')
 assert.equal(mine(0)[0].waiting,true);assert.equal(mine(1)[0].waiting,false);assert.equal(mine(2)[0].paid,true)
 assert.deepEqual(c.dues(s).map(d=>[d.id,d.total]),[[s.members[1].id,amounts[1]]])
 assert.deepEqual(c.paymentRecords(s).map(r=>[r.name,r.amount,r.state]),[['甲',12300,'待核銷'],['乙',45600,'未收費'],['丙',78900,'已收費']])
 assert.deepEqual(s.reminders[0].refs,[o.links[1].id])
 own({type:'approveClaims',ids:[pending]})
 const second=run({type:'claim',...pick(mine(1)[0]),method:'現金'},1)
 own({type:'approveClaims',ids:[second]})
 assert.deepEqual(o.paid,['丙','甲','乙'])
 assert.equal(c.monthReport(s,c.day().slice(0,7)).paid,0,'food does not enter venue revenue')
})
test('ambiguous old pending diner claims require manual review without rewriting history',()=>{
 const s=c.seedProfiles(c.fresh()),run=a=>c.apply(s,a,'sim-0',false),own=a=>c.apply(s,a),member=s.members[0]
 const orderId=own({type:'manual',order:{date:c.day(),shop:'舊版測試',items:[{name:'甲',label:'餐',qty:1,amount:10000},{name:'乙',label:'餐',qty:1,amount:10000}],fees:[]}}),o=s.orders[0]
 for(const name of ['甲','乙'])own({type:'linkFood',orderId,name,member:member.id})
 const pending=run({type:'claim',...pick(c.bills(s,member)[0]),method:'現金'})
 for(const l of o.links)delete l.id
 const req=s.claims.find(x=>x.id===pending);req.ref=orderId;delete req.title
 const before=structuredClone(s)
 const v=c.view(s,'sim-0',false)
 assert.deepEqual(s.orders,before.orders);assert.deepEqual(s.claims,before.claims)
 assert.ok(v.bills.every(r=>r.needsReview&&r.waiting))
 assert.deepEqual(c.dues(s),[],'never chase an ambiguous balance')
 assert.deepEqual(c.paymentRecords(s).map(r=>r.state),['待人工核對','待人工核對'])
 assert.throws(()=>own({type:'approveClaims',ids:[pending]}),/人工核對/)
 assert.throws(()=>run({type:'claim',ref:orderId,method:'現金'}),/人工核對/)
 assert.deepEqual(o.paid,[]);assert.equal(req.state,'pending')
 // Once the owner explicitly returns the ambiguous claim, future claims can be
 // made against stable references; the returned old request is not reassigned.
 own({type:'review',kind:'claim',id:pending,decision:'rejected',reason:'請重新確認'})
 c.upgrade(s)
 assert.equal(req.ref,orderId)
 assert.equal(new Set(c.bills(s,member).map(r=>r.ref)).size,2)
 assert.ok(c.bills(s,member).every(r=>!r.waiting))
})
test('one unambiguous legacy link keeps its original reference and reports pending settlement',()=>{
 const {s,own,run,orderId,bill}=owing(),o=s.orders[0],row=bill(14500)
 delete o.links[0].id
 const pending=run({type:'claim',ref:orderId,amount:row.amount,method:'現金'})
 assert.equal(c.paymentRecords(s).find(r=>r.name==='晴').state,'待核銷')
 assert.equal(o.links[0].id,undefined)
 own({type:'approveClaims',ids:[pending]})
 assert.equal(c.paymentRecords(s).find(r=>r.name==='晴').state,'已收費')
})
test('manual reminders list only unpaid bills, split out pending claims and stop once settled',()=>{
 const {s,run,own,mine,host,ids,bill}=owing(),due=()=>host().dues.find(d=>d.id===ids[0])
 assert.equal(due().total,44500);assert.equal(due().rows.length,3);assert.equal(due().reminded,'')
 assert.equal(mine().reminder,null)
 run({type:'claim',...pick(bill(20000)),method:'轉帳'})
 assert.equal(due().total,24500);assert.equal(due().waiting,1);assert.equal(due().waitingTotal,20000)
 assert.equal(own({type:'remind',members:[ids[0]]}),1)
 assert.equal(mine().reminder.total,24500);assert.ok(due().reminded)
 assert.deepEqual(mine().reminder.rows.map(r=>r.amount).sort(),[10000,14500])
 // Nobody else sees the notice or the overview.
 assert.equal(mine(1).reminder,null);assert.deepEqual(mine(1).dues,[]);assert.deepEqual(mine(2).unlinkedDues,[])
 assert.ok(!JSON.stringify(mine(1)).includes('便當店'))
 // A rejected claim was not part of this reminder. Sending again picks it up.
 own({type:'review',kind:'claim',id:s.claims[0].id,decision:'rejected',reason:'未收到'})
 assert.equal(mine().reminder.total,24500)
 own({type:'remind',members:ids})
 assert.equal(mine().reminder.total,44500);assert.equal(s.reminders.filter(r=>r.member===ids[0]).length,1)
 run({type:'claimMany',items:mine().bills.map(pick),method:'現金'})
 assert.equal(mine().reminder,null);assert.equal(due(),undefined)
 assert.throws(()=>own({type:'remind',members:[ids[0]]}),/沒有待付/)
 // Waived, free and cancelled entries are never chased.
 own({type:'pay',code:'101',person:s.events[0].people[1].id,state:'free'})
 assert.equal(mine(1).reminder,null);assert.equal(host().dues.length,0)
})
test('only the owner can remind, and unlinked names are reported instead of guessed',()=>{
 const {s,run,own,host,ids}=owing()
 own({type:'role',id:ids[2],role:'super'})
 for(const i of [0,2])assert.throws(()=>run({type:'remind',members:[ids[0]]},i),/屋主/)
 assert.throws(()=>c.apply(s,{type:'remind',members:[ids[0]]},'stranger',false),/屋主/)
 for(const members of [undefined,[],'all',['missing']])assert.throws(()=>own({type:'remind',members}))
 assert.equal(s.reminders.length,0)
 own({type:'add',code:'101',name:'現場朋友'})
 assert.deepEqual(host().unlinkedDues.map(r=>[r.name,r.amount]).sort(),[['現場朋友',10000],['路人',5000]].sort())
 assert.ok(!host().dues.some(d=>['現場朋友','路人'].includes(d.name)))
})
test('several bills are claimed together or not at all',()=>{
 const {s,run,mine,bill}=owing(),items=mine().bills.map(pick),send=(x,i=0)=>run({type:'claimMany',items:x,method:'轉帳',memo:'末五碼 12345'},i)
 for(const bad of [[],undefined,[items[0],items[0]],[items[0],{...items[1],amount:1}],[items[0],{ref:items[1].ref}],[items[0],{ref:'missing',amount:100}]])assert.throws(()=>send(bad))
 assert.throws(()=>send(items,1),/不屬於你/)
 assert.throws(()=>run({type:'claimMany',items,method:'支票'}),/付款方式/)
 assert.equal(s.claims.length,0)
 assert.equal(send(items.slice(0,2)),2)
 assert.equal(new Set(s.claims.map(x=>x.batch)).size,1);assert.ok(s.claims[0].batch)
 assert.ok(s.claims.every(x=>x.memo==='末五碼 12345'&&x.state==='pending'))
 assert.throws(()=>send(items),/已送審/);assert.equal(s.claims.length,2)
 run({type:'review',kind:'claim',id:s.claims[0].id,decision:'withdrawn'})
 assert.equal(mine().bills.filter(b=>b.waiting).length,1)
 assert.ok(bill(14500))
})
test('batch approval is owner-only, atomic and updates entrance and food payments',()=>{
 const {s,run,own,orderId,mine}=owing()
 run({type:'claimMany',items:mine().bills.map(pick),method:'轉帳'})
 const ids=s.claims.map(x=>x.id)
 assert.throws(()=>run({type:'approveClaims',ids}),/權限/)
 own({type:'role',id:s.members[2].id,role:'super'})
 assert.throws(()=>run({type:'approveClaims',ids},2),/權限/)
 for(const bad of [[],undefined,[ids[0],ids[0]],[ids[0],'missing']])assert.throws(()=>own({type:'approveClaims',ids:bad}))
 // One changed bill blocks the whole batch.
 const last=s.claims.at(-1),amount=last.amount
 last.amount++
 assert.throws(()=>own({type:'approveClaims',ids}),/帳目已變動/)
 assert.ok(s.claims.every(x=>x.state==='pending'));assert.ok(mine().bills.every(b=>!b.paid))
 last.amount=amount
 assert.equal(own({type:'approveClaims',ids}),3)
 assert.ok(mine().bills.every(b=>b.paid));assert.deepEqual(s.orders.find(o=>o.id===orderId).paid,['晴'])
 assert.ok(s.claims.every(x=>x.state==='approved'&&x.reviewer==='屋主'))
 assert.throws(()=>own({type:'approveClaims',ids}),/已處理/)
})
test('ledgers saved before reminders existed still open',()=>{
 const {s}=owing()
 delete s.reminders
 const v=c.view(JSON.parse(JSON.stringify(s)),'host',true)
 assert.equal(v.dues.length,2);assert.equal(v.reminder,null)
})
test('HTTP reminders and batch settlement trust the stored role only',async()=>{
 const env={DB:mockDB(),ADMIN_KEY:c.uid()},host=c.uid(),a=c.uid(),b=c.uid()
 const {invite}=(await call(env,{type:'save',event:{...event,cap:6}},host,'',true)).data
 await call(env,{type:'save',event:{...event,cap:6,start:'18:00',end:'20:00'}},host,'',true)
 for(const [user,name] of [[a,'甲'],[b,'乙']])for(const code of ['101','102'])await call(env,{type:'join',code,name},user,invite)
 const dues=(await call(env,{type:'load'},host,'',true)).data.dues
 assert.deepEqual(dues.map(d=>d.total),[20000,20000])
 assert.equal((await call(env,{type:'remind',members:dues.map(d=>d.id),admin:true},a,invite)).status,400)
 assert.equal((await call(env,{type:'remind',members:[dues[0].id]},host,'',true)).data.result,1)
 const mine=(await call(env,{type:'load'},a,invite)).data
 assert.equal(mine.reminder.total,20000);assert.deepEqual(mine.dues,[])
 assert.equal((await call(env,{type:'load'},b,invite)).data.reminder,null)
 const sent=(await call(env,{type:'claimMany',items:mine.bills.map(pick),method:'現金'},a,invite)).data
 assert.equal(sent.result,2);assert.equal(sent.reminder,null)
 const ids=sent.claims.map(x=>x.id)
 assert.equal((await call(env,{type:'approveClaims',ids},a,invite)).status,400)
 assert.equal((await call(env,{type:'approveClaims',ids},host,'',true)).data.result,2)
 assert.ok((await call(env,{type:'load'},a,invite)).data.bills.every(x=>x.paid))
})
test('usual payment method follows the member own submissions and stays private',()=>{
 const {s,run,own,mine,host}=owing()
 assert.equal(mine().usualMethod,'')
 const add=(method,state='approved',batch)=>s.claims.unshift({id:c.uid(),author:s.members[0].id,ref:c.uid(),method,state,sent:'2026-12-01 10:00',...(batch?{batch}:{})})
 add('現金');assert.equal(mine().usualMethod,'現金')
 add('轉帳');assert.equal(mine().usualMethod,'轉帳')
 // One batch of three is a single choice, so cash is still tied and then ahead.
 for(let i=0;i<3;i++)add('LINE Pay','approved','same')
 add('現金');assert.equal(mine().usualMethod,'現金')
 for(const state of ['rejected','withdrawn'])for(let i=0;i<4;i++)add('其他',state)
 assert.equal(mine().usualMethod,'現金')
 for(let i=0;i<10;i++)add('轉帳')
 assert.equal(mine().usualMethod,'轉帳')
 assert.equal(mine(1).usualMethod,'');assert.equal(host().usualMethod,'')
 // The private chat offers it first, and every other method stays available.
 const number=mine().bills[0].ref.slice(0,8).toUpperCase(),labels=i=>c.quick(s,'sim-'+i,false,'付款 '+number).slice(0,4).map(x=>x[0])
 assert.equal(labels(0)[0],'常用 · 轉帳');assert.equal(new Set(labels(0)).size,4)
 assert.ok(labels(1).every(x=>!x.startsWith('已付')&&!x.startsWith('常用')))
 // A prefilled choice is only a default.
 run({type:'claim',...pick(mine().bills[0]),method:'現金'})
 assert.equal(s.claims[0].method,'現金')
})
function wishing(){
 const s=c.seedProfiles(c.fresh()),run=(a,i=0)=>c.apply(s,a,'sim-'+i,false),own=a=>c.apply(s,a)
 const wish=(i,title='願望',cat=1)=>run({type:'saveWish',cat,title,amount:50000},i)
 return {s,run,own,wish,see:(i=0)=>c.view(s,'sim-'+i,false).wishes,host:()=>c.view(s,'host',true)}
}
test('every player keeps at most three open wishes and edits only their own',()=>{
 const {s,run,own,wish,see,host}=wishing(),ids=[wish(0,'甲'),wish(0,'乙'),wish(0,'丙')]
 assert.throws(()=>wish(0,'丁'),/最多 3 張/)
 wish(1,'別人的');own({type:'saveWish',cat:0,title:'屋主的'})
 assert.equal(run({type:'saveWish',id:ids[0],cat:2,title:'甲改',note:'說明',amount:0}),ids[0])
 const mine=see().find(w=>w.id===ids[0])
 assert.equal(mine.title,'甲改');assert.equal(mine.cat,2);assert.ok(mine.edited);assert.equal(see().length,5)
 assert.throws(()=>run({type:'saveWish',id:ids[0],cat:1,title:'偷改'},1),/自己/)
 assert.throws(()=>own({type:'saveWish',id:ids[0],cat:1,title:'偷改'}),/自己/)
 assert.throws(()=>run({type:'removeWish',id:ids[0]},1),/自己/)
 for(const bad of [{cat:3},{cat:'1'},{title:''},{amount:-1},{amount:1.5}])assert.throws(()=>run({type:'saveWish',cat:1,title:'x',...bad},2))
 assert.throws(()=>c.apply(s,{type:'saveWish',cat:1,title:'x'},'stranger',false),/登入/)
 run({type:'removeWish',id:ids[1]});wish(0,'丁')
 own({type:'removeWish',id:ids[2]})
 // Only the wisher and the owner see who asked.
 assert.equal(see(1).find(w=>w.id===ids[0]).name,undefined);assert.equal(see(0).find(w=>w.id===ids[0]).name,'小晴')
 assert.equal(host().wishes.find(w=>w.id===ids[0]).name,'小晴')
 assert.ok(!JSON.stringify(see(1)).includes(s.members[0].id))
})
test('seconding counts each member once, never the wisher, and can be taken back',()=>{
 const {s,run,own,wish,see}=wishing(),a=wish(0,'先'),b=wish(1,'後')
 const vote=(i,id,on=true)=>run({type:'voteWish',id,on},i)
 assert.throws(()=>vote(0,a),/自己/)
 vote(2,b);assert.equal(vote(2,b),1);assert.equal(own({type:'voteWish',id:b,on:true}),2)
 assert.deepEqual(see().map(w=>[w.title,w.votes]),[['後',2],['先',0]])
 assert.equal(see(2)[0].voted,true);assert.equal(see(3)[0].voted,false)
 assert.equal(vote(2,b,false),1)
 assert.throws(()=>vote(2,'missing'),/已實現或移除/)
 assert.equal(s.wishes.length,2)
})
test('the owner grants a wish as a public expense, and deleting it restores the ornament',()=>{
 const {s,run,own,wish,see,host}=wishing(),id=wish(0,'場地風扇',0);wish(0);wish(0)
 run({type:'voteWish',id,on:true},1)
 own({type:'role',id:s.members[2].id,role:'super'})
 const grant={type:'grantWish',id,date:c.day(),label:'風扇',amount:59000}
 for(const i of [0,2])assert.throws(()=>run(grant,i),/大師玩家/)
 for(const bad of [{date:'x'},{amount:0},{label:''}])assert.throws(()=>own({...grant,...bad}))
 assert.equal(s.expenses.length,0);assert.equal(see().find(w=>w.id===id).state,'open')
 const expense=own(grant),gift=see(1).find(w=>w.id===id)
 assert.equal(gift.state,'granted');assert.deepEqual(gift.expense,{date:c.day(),label:'風扇',amount:59000})
 const cat=host().reports[c.day().slice(0,7)].cats[0]
 assert.equal(cat.label,'場地費');assert.equal(cat.spent,59000)
 assert.throws(()=>own(grant),/已實現/);assert.equal(s.expenses.length,1)
 assert.throws(()=>run({type:'voteWish',id,on:true},3));assert.throws(()=>run({type:'saveWish',id,cat:0,title:'改'}))
 // A granted wish frees its slot. Later corrections to the expense show on the gift.
 wish(0,'新的')
 own({type:'expense',id:expense,date:c.day(),cat:0,label:'風扇兩台',amount:99000})
 assert.equal(see().find(w=>w.id===id).expense.amount,99000)
 own({type:'deleteExpense',id:expense})
 const back=see().find(w=>w.id===id)
 assert.equal(back.state,'open');assert.equal(back.votes,1);assert.equal(back.expense,undefined)
})
test('ornaments with more votes always hang higher and never overlap',()=>{
 const html=fs.readFileSync('dist/tableday.html','utf8'),src=html.match(/const boughs=[\s\S]*?\n}\n/)[0]
 const hang=vm.runInNewContext(src+';hang')
 for(let n=0;n<=22;n++)for(let k=0;k<30;k++){
  const wishes=Array.from({length:n},(_,i)=>({id:i,votes:(i*7+k*3)%(k%9+1)})).sort((a,b)=>b.votes-a.votes)
  const spots=hang(wishes)
  assert.equal(spots.length,Math.min(n,15))
  spots.forEach((a,i)=>spots.slice(i+1).forEach(b=>{
   if(a.w.votes>b.w.votes)assert.ok(a.y<b.y)
   assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>=70)
  }))
 }
 const [one]=hang([{votes:0}]),[star]=hang([{votes:5}])
 assert.ok(star.y<one.y)
})
test('pressing an ornament keeps its position',()=>{
 // The shared button:active transform replaces any transform used for placement.
 const css=fs.readFileSync('client/style.css','utf8'),rule=css.match(/\.ornament,\.gift\{[^}]*\}/)[0]
 assert.match(css,/button:active[^{]*\{transform:/)
 assert.match(rule,/translate:-50% 0/);assert.doesNotMatch(rule,/transform:/)
})
test('HTTP wishes use the signed-in member and hide other names',async()=>{
 const env={DB:mockDB(),ADMIN_KEY:c.uid()},host=c.uid(),a=c.uid(),b=c.uid()
 const {invite}=(await call(env,{type:'load'},host,'',true)).data
 await call(env,{type:'profile',name:'甲某'},a,invite);await call(env,{type:'profile',name:'乙某'},b,invite)
 const id=(await call(env,{type:'saveWish',cat:1,title:'新桌遊',author:'owner'},a,invite)).data.result
 const voted=(await call(env,{type:'voteWish',id,on:true},b,invite)).data
 assert.equal(voted.wishes[0].votes,1);assert.ok(!JSON.stringify(voted.wishes).includes('甲某'))
 const grant={type:'grantWish',id,date:c.day(),label:'新桌遊',amount:80000,admin:true}
 assert.equal((await call(env,grant,b,invite)).status,400)
 assert.equal((await call(env,grant,host,'',true)).data.wishes[0].state,'granted')
})

test('events can run past midnight',()=>{
 const s=c.fresh(),d=c.plus(c.day(),3),next=c.plus(d,1),late={...event,cap:9,date:d,start:'19:00',end:'02:00'}
 const save=e=>c.apply(s,{type:'save',event:{...event,cap:9,...e}},'',true),code=save(late),e=s.events[0]
 assert.equal(c.ends(e),next+' 02:00');assert.equal(c.status(e),'報名中')
 assert.match(c.info(e),/19:00–隔日 02:00/)
 // The venue stays taken until the event really ends.
 assert.throws(()=>save({date:next,start:'01:00',end:'05:00'}),/重疊/)
 assert.throws(()=>save({date:d,start:'23:00',end:'23:30'}),/重疊/)
 save({date:next,start:'02:00',end:'05:00'});save({date:d,start:'14:00',end:'19:00'})
 assert.throws(()=>save({date:c.plus(d,-1),start:'20:00',end:'15:00'}),/重疊/)
 assert.throws(()=>save({date:c.plus(d,5),start:'19:00',end:'19:00'}),/不能相同/)
 assert.deepEqual(c.during(s.events,next).map(x=>x.start).sort(),['02:00','19:00'])
 assert.match(c.bot(s,'時段 '+next,'a'),/前日 19:00–02:00/)
 // Midnight itself leaves the next day free.
 const m=c.plus(d,8);save({date:m,start:'19:00',end:'00:00'})
 assert.equal(c.during(s.events,c.plus(m,1)).length,0);save({date:c.plus(m,1),start:'00:00',end:'03:00'})
 // Arrival and departure may fall on either day.
 const go=(arrival,departure)=>c.join({...e,people:[],waitlist:[]},'小晴','u',false,{arrival,departure})
 for(const [a,b] of [['',''],['18:30','23:00'],['23:00','01:00'],['00:30',''],['','02:30'],['00:10','01:50']])go(a,b)
 for(const [a,b] of [['01:00','23:00'],['02:00',''],['','19:00'],['01:00','00:30']])assert.throws(()=>go(a,b),/時間/)
 assert.equal(s.events[0].code,code)
})
test('an overnight event ends the next day, not on its start date',()=>{
 const RealDate=Date,at=iso=>{globalThis.Date=class extends RealDate{constructor(...a){a.length?super(...a):super(iso)}static now(){return RealDate.parse(iso)}}}
 const e={...event,cap:5,people:[],date:'2027-01-31',start:'19:00',end:'02:00'}
 try{
  at('2027-01-31T17:30:00Z');assert.equal(c.day(),'2027-02-01');assert.equal(c.status(e),'報名中')
  at('2027-01-31T18:00:00Z');assert.equal(c.status(e),'已結束')
 }finally{globalThis.Date=RealDate}
})

test('24:00 closes the day and is stored as midnight',()=>{
 const s=c.fresh(),d=c.plus(c.day(),4),save=e=>c.apply(s,{type:'save',event:{...event,cap:9,date:d,...e}},'',true)
 // A whole day, chosen as 00:00 to 24:00.
 save({start:'00:00',end:'00:00'});const e=s.events[0]
 assert.equal(c.ends(e),c.plus(d,1)+' 00:00')
 assert.throws(()=>save({start:'12:00',end:'13:00'}),/重疊/)
 save({date:c.plus(d,1),start:'00:00',end:'01:00'});save({date:c.plus(d,-1),start:'22:00',end:'00:00'})
 const go=(t,arrival,departure)=>c.join({...t,people:[],waitlist:[]},'小晴','u',false,{arrival,departure})
 go(e,'00:00','12:00');go(e,'20:00','00:00');go(e,'','00:00')
 go({...e,start:'14:00',end:'18:00'},'15:00','00:00');go({...e,start:'19:00',end:'02:00'},'20:00','00:00')
 c.register(s,'sim-9','小測','sim')
 c.bot(s,'開團 '+c.plus(d,6)+' 19:00 24:00 6 100 午夜團','sim-9')
 assert.equal(s.proposals[0].event.end,'00:00')
})

test('LINE ambiguous own display codes never create a chooseable payment method',()=>{
 const {s,mine}=owing(),user='sim-0',rows=mine().bills
 const a=s.events[0].people.find(p=>p.user===user),b=s.events[1].people.find(p=>p.user===user)
 a.id='01234567'+'a'.repeat(24);b.id='01234567'+'b'.repeat(24)
 const web={bills:'https://fixture.example/#page=5'}
 const answer=c.bot(s,'付款 01234567',user,'',false,undefined,web)
 assert.match(answer,/簡短編號重複/)
 assert.match(answer,/#page=5/)
 const options=c.quick(s,user,false,'付款 01234567')
 assert.ok(options.every(x=>!x[1].includes('01234567')))
 assert.match(c.bot(s,'申請核銷 01234567 現金',user,'',false,undefined,web),/簡短編號重複/)
 assert.equal(s.claims.length,0)
})
