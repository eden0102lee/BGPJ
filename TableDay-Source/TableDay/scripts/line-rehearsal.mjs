import {randomBytes,createHmac} from 'node:crypto'
import assert from 'node:assert/strict'
import app from '../dist/server/index.js'

// All identities, LINE replies and rows are discarded at the end of a rehearsal.
export async function rehearsal(){
  const uid=()=>randomBytes(16).toString('hex')
  const admin=uid(), tester='U'+uid(), bot='U'+uid(), replies=[]
  let row
  const db={prepare:()=>({
    first:async()=>row,
    bind:(data,revision=0)=>({run:async()=>{
      assert.equal(row?.revision||0,revision)
      row={data,revision:revision+1}
      return {meta:{changes:1}}
    }})
  })}
  const env={
    DB:db,NODE_SERVICE:true,ADMIN_KEY:admin,LINE_TEST_USER_ID:tester,LINE_BOT_ID:bot,
    LINE_CHANNEL_SECRET:uid(),LINE_CHANNEL_ACCESS_TOKEN:uid(),
    lineFetch:async(url,init)=>{
      if(url.endsWith('/profile/'+tester))return Response.json({userId:tester,displayName:'試跑會員'})
      assert.equal(url,'https://api.line.me/v2/bot/message/reply')
      replies.push(JSON.parse(init.body).messages[0].text)
      return Response.json({})
    }
  }
  const club=async body=>{
    const res=await app.fetch(new Request('http://localhost/api/club',{method:'POST',headers:{'x-table-user':uid(),'x-admin':admin},body:JSON.stringify(body)}),env)
    assert.equal(res.status,200)
    return res.json()
  }
  const webhook=async (events,bad=false)=>{
    const body=JSON.stringify({destination:bot,events})
    const sig=createHmac('sha256',env.LINE_CHANNEL_SECRET).update(body).digest('base64')
    const res=await app.fetch(new Request('http://localhost/api/line/webhook',{method:'POST',headers:{'x-line-signature':bad?'invalid':sig},body}),env)
    assert.equal(res.status,bad?401:200)
  }
  const message=text=>({type:'message',source:{type:'user',userId:tester},replyToken:uid(),webhookEventId:uid(),message:{type:'text',text,id:uid()}})
  const date=new Date(Date.now()+32*3600000).toISOString().slice(0,10)
  const event={date,title:'本機試跑',cap:6,fee:10000,start:'19:00',end:'22:00',art:1}
  const code=(await club({type:'save',event})).result
  const join=message('參加 '+code+' +2')
  await webhook([])
  await webhook([join],true)
  await webhook([{...join,source:{type:'group',userId:tester}},{...join,source:{type:'user',userId:'U'+uid()}}])
  assert.equal(replies.length,0)
  await webhook([join,join,message('帳單')])
  assert.equal(replies.length,2)
  assert.match(replies[1],/300/)
  const ref=replies[1].match(/未付款 #([0-9A-F]{8})/)[1]
  await webhook([message('申請核銷 '+ref+' 現金 測試')])
  const before=await club({type:'load'}),month=date.slice(0,7)
  assert.equal(before.reports[month].paid,0)
  assert.equal(before.claims.length,1)
  const result=await club({type:'review',kind:'claim',id:before.claims[0].id,decision:'approved'})
  await webhook([message('帳單')])
  assert.match(replies.at(-1),/已結清/)
  const summary={seats:result.events[0].headcount,amount:result.claims[0].amount/100,paid:result.reports[month].paid/100}
  assert.deepEqual(summary,{seats:3,amount:300,paid:300})
  return summary
}
