import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHmac,webcrypto} from 'node:crypto'
import vm from 'node:vm'
import {tableDay} from '../dist/test-lib.mjs'
import selfHosted from '../dist/server/index.js'
import production from '../dist/site/worker.js'
import loadHostedPdf from '../dist/site/public/pdf.js'
import {openDatabase} from '../site/dev.mjs'
import {receiptRows,syntheticReceiptPdf} from './fixtures/synthetic-receipt.mjs'

if(!globalThis.crypto)globalThis.crypto=webcrypto
const C=tableDay(),R=C.R
const revised=(from,to,rows=receiptRows)=>rows.map(s=>s===from?to:s)
const load=async(rows=receiptRows,pages=[])=>R.parse(await R.extract(syntheticReceiptPdf(rows,pages)))
const assertNoPrivateMarkers=value=>{
  assert.doesNotMatch(JSON.stringify(value),/虛構付款資料|虛構地址|第二頁測試隱私/)
}

test('synthetic CJK PDF: extracted columns, diner groups, fees, discounts and tail differences',async()=>{
  const pdf=syntheticReceiptPdf()
  assert.deepEqual(pdf,syntheticReceiptPdf(),'same input yields identical PDF bytes')
  const text=await R.extract(pdf)
  assertNoPrivateMarkers(text)
  const order=R.parse(text)
  assert.deepEqual([order.date,order.clock,order.shop,order.subtotal,order.total],
    ['2026-10-18','18:21','虛構餐館',99000,102400])
  assert.deepEqual(order.items.map(i=>[i.name,i.label,i.amount]),[
    ['測試甲','測試牛肉麵',20000],['測試甲','測試豆花',17000],
    ['測試乙','測試雞肉麵',31000],['測試丙','測試素食麵',31000],
  ])
  assert.deepEqual(order.fees.map(f=>[f.label,f.amount]),[
    ['外送費',1000],['服務費',6900],['外送費優惠',-1000],['會員獎勵',-3500],
  ])
  assert.deepEqual(R.split(order).map(r=>r.amount),[38200,32100,32100])
  assert.deepEqual(R.split(order,'ratio').map(r=>r.amount),[38300,32100,32000])
  assertNoPrivateMarkers(order)
})

test('synthetic PDF: fractional currency and net discount preserve every cent',async()=>{
  let rows=revised('1 測試牛肉麵 $200.00','1 測試牛肉麵 $200.01')
  rows=revised('餐點小計金額 $990.00','餐點小計金額 $990.01',rows)
  rows=revised('總計 $1,024.00','總計 $1,024.01',rows)
  const cents=await load(rows)
  assert.equal(cents.total,102401)
  assert.deepEqual(R.split(cents).map(r=>r.amount),[38135,32133,32133])
  rows=revised('總計 $1,024.00','總計 $934.00')
  rows=revised('服務費 $69.00','服務費 $9.00',rows)
  rows=revised('會員獎勵 -$35.00','會員獎勵 -$65.00',rows)
  const discount=await load(rows)
  assert.equal(discount.total,93400)
  assert.ok(R.split(discount).every(r=>r.fee<0))
  for(const order of [cents,discount])for(const method of ['equal','ratio']){
    const parts=R.split(order,method)
    assert.equal(parts.reduce((s,r)=>s+r.amount,0),order.total)
    assert.ok(parts.every(r=>r.amount>=0))
  }
})

test('synthetic PDF: reject changed subtotal, fees, unsupported layout and non-PDF data',async()=>{
  await assert.rejects(()=>load(revised('1 測試牛肉麵 $200.00','1 測試牛肉麵 $199.00')),/餐點加總和小計不符/)
  await assert.rejects(()=>load(revised('服務費 $69.00','服務費 $59.00')),/附加費或折扣與實付總計不符/)
  await assert.rejects(()=>load(['日期 2026-10-18','其他平台測試格式','總額 $1,024.00']),/含文字的繁中電子明細 PDF/)
  await assert.rejects(()=>R.extract(new TextEncoder().encode('not PDF')),/5 MB 內的 PDF/)
})

test('synthetic PDF: valid first page stops before a separate payment/detail page',async()=>{
  const rows=receiptRows.slice(0,receiptRows.indexOf('款項'))
  const pdf=syntheticReceiptPdf(rows,[['付款方式','第二頁測試隱私']])
  const text=await R.extract(pdf)
  assert.equal(R.parse(text).total,102400)
  assertNoPrivateMarkers(text)
})

const origin='https://fixture.invalid'
function mockDatabase(){
  let row
  return {prepare(){return {
    first:async()=>row,
    bind(data,rev=0){return {async run(){
      if((row?.revision||0)!==rev)return {meta:{changes:0}}
      row={data,revision:rev+1};return {meta:{changes:1}}
    }}}
  }}}
}

test('synthetic PDF via signed LINE file and PDF preview APIs: privacy, authorization and deduplication',async()=>{
  const pdf=syntheticReceiptPdf(),bad=syntheticReceiptPdf(revised('服務費 $69.00','服務費 $59.00'))
  const sent=[]
  let downloads=0
  const env={DB:mockDatabase(),ADMIN_KEY:C.uid(),LINE_CHANNEL_SECRET:C.uid(),
    LINE_CHANNEL_ACCESS_TOKEN:C.uid(),LINE_ADMIN_USER_ID:'fixture-owner',lineFetch:async(u,o)=>{
      if(u.endsWith('/content')){downloads++;return new Response(u.includes('bad-file')?bad:pdf)}
      if(u.endsWith('/message/reply')){sent.push(JSON.parse(o.body).messages[0].text);return new Response('{}')}
      throw Error('Unexpected mock LINE request')
    }}
  const receive=evt=>{
    const body=JSON.stringify({events:[evt]})
    const sign=createHmac('sha256',env.LINE_CHANNEL_SECRET).update(body).digest('base64')
    return selfHosted.fetch(new Request(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':sign},body}),env)
  }
  const ownerHeaders={'x-table-user':C.uid(),'x-admin':env.ADMIN_KEY}
  const post=(route,headers,body)=>selfHosted.fetch(new Request(origin+route,{method:'POST',headers,body}),env)
  const read=async()=>await (await post('/api/club',ownerHeaders,JSON.stringify({type:'load'}))).json()
  const event={type:'message',source:{type:'user',userId:'fixture-owner'},message:{type:'file',id:'good-file',fileName:'synthetic.pdf',fileSize:pdf.length},webhookEventId:'one',replyToken:'fixture-reply'}

  assert.equal((await post('/api/pdf',{'x-table-user':C.uid()},pdf)).status,403)
  const preview=await post('/api/pdf',ownerHeaders,pdf)
  assert.equal(preview.status,200)
  const order=(await preview.json()).order
  assert.equal(order.total,102400);assertNoPrivateMarkers(order)
  assert.equal((await read()).orders.length,0,'preview must not create an order')
  const rejected=await post('/api/pdf',ownerHeaders,bad)
  assert.equal(rejected.status,400);assert.match((await rejected.json()).error,/不符/)
  assert.equal((await read()).orders.length,0,'rejected preview must not create an order')

  await receive({...event,source:{type:'user',userId:'unknown'},webhookEventId:'unknown'})
  assert.match(sent.pop(),/邀請指令/);assert.equal(downloads,0)
  await receive(event);assert.match(sent[0],/382/)
  await receive(event);assert.equal(sent.length,1);assert.equal(downloads,1)
  await receive({...event,webhookEventId:'duplicate-order'})
  assert.match(sent[1],/重複/);assert.equal(downloads,2)
  await receive({...event,message:{...event.message,id:'bad-file'},webhookEventId:'bad-order'})
  assert.match(sent[2],/未入帳/)
  const ledger=await read()
  assert.equal(ledger.orders.length,1);assert.equal(ledger.orders[0].total,102400)
  assertNoPrivateMarkers(ledger)
})

test('production hosted PDF module: parsed JSON is the only payload, server protects duplicate and bad totals',async t=>{
  // The hosted UI loads the built pdf.js module, extracts in the browser, then posts
  // type:manual with parsed order and fromPDF. Exercise that flow with the identical
  // parser and built hosted module against the local Worker/SQLite adapter, not live D1.
  if(!process.versions.node||Number(process.versions.node.split('.')[0])<24){
    t.skip('production local SQLite requires Node 24');return
  }
  const pdfTools=loadHostedPdf()
  const source=readFileSync(new URL('../receipt.js',import.meta.url),'utf8')
  const hostedReceipt=vm.runInNewContext(source+'\nreceiptTools()',{
    loadReceiptPdf:()=>pdfTools,TextDecoder
  })
  const parsed=hostedReceipt.parse(await hostedReceipt.extract(syntheticReceiptPdf()))
  const order=JSON.parse(JSON.stringify(parsed))
  // Prevent this fixed-date fixture from depending on archival timing as years pass.
  order.date=C.day()
  const env={DB:await openDatabase(),ADMIN_KEY:C.uid()}
  t.after(()=>env.DB.close())
  let cookie=''
  const post=async(path,body)=>{
    const r=await production.fetch(new Request(origin+path,{method:'POST',headers:{origin,cookie},body:JSON.stringify(body)}),env)
    for(const c of r.headers.getSetCookie())cookie=c.split(';')[0]
    return {status:r.status,data:await r.json()}
  }
  const owner=await post('/api/auth/owner',{key:env.ADMIN_KEY,username:'fixtureowner',salt:'0'.repeat(32),proof:'a'.repeat(64)})
  assert.equal(owner.status,200)
  const payload={type:'manual',order,fromPDF:true}
  assertNoPrivateMarkers(payload)
  const imported=await post('/api/club',payload)
  assert.equal(imported.status,200,JSON.stringify(imported.data))
  assert.equal(imported.data.orders[0].total,102400)
  assert.equal(imported.data.orders[0].source,'pdf')
  const duplicate=await post('/api/club',payload)
  assert.equal(duplicate.status,400);assert.match(duplicate.data.error,/重複/)
  const wrong=await post('/api/club',{...payload,order:{...order,total:102399}})
  assert.equal(wrong.status,400);assert.match(wrong.data.error,/不符/)
  const read=await post('/api/club',{type:'load'})
  assert.equal(read.data.orders.length,1)
  assertNoPrivateMarkers(read.data)
})
