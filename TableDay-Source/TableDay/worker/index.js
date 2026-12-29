// D1 CAS keeps the last seat, payments and duplicate checks atomic.
async function txn(env,fn){
  for(let i=0;i<8;i++){
    const row=await env.DB.prepare('SELECT revision,data FROM club WHERE id=1').first()
    const s=row?JSON.parse(row.data):D.fresh(),revision=row?.revision||0
    const result=fn(s,revision)
    if(result.readOnly&&row)return result.value
    const next=JSON.stringify(s)
    if(encoder.encode(next).length>1900000)throw Error('此空間即將達到資料上限，請先備份並整理歷史活動。')
    const op=row?env.DB.prepare('UPDATE club SET revision=revision+1, data=? WHERE id=1 AND revision=?').bind(next,revision):env.DB.prepare('INSERT OR IGNORE INTO club (id,revision,data) VALUES (1,1,?)').bind(next)
    const saved=await op.run()
    if(saved.meta.changes)return result.value
  }
  throw Error('同時操作人數較多，請再試一次。')
}
const hasLogin=env=>!!(env.NODE_SERVICE&&env.LINE_LOGIN_CHANNEL_ID&&env.LIFF_ID)
async function verifyLine(req,env){
  const idToken=req.headers.get('x-line-id-token')
  if(!idToken||idToken.length>8000)throw Error('請先登入 LINE。')
  const res=await (env.lineFetch||fetch)('https://api.line.me/oauth2/v2.1/verify',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({id_token:idToken,client_id:env.LINE_LOGIN_CHANNEL_ID})
  })
  if(!res.ok)throw Error('LINE 登入已過期，請重新登入。')
  const data=await res.json()
  if(data.iss!=='https://access.line.me'||String(data.aud)!==String(env.LINE_LOGIN_CHANNEL_ID)||!(Number(data.exp)>Date.now()/1000)||!/^U[a-f0-9]{32}$/i.test(data.sub)||typeof data.name!=='string'||!data.name.trim())throw Error('無法驗證 LINE 帳號或名稱，請確認授權。')
  return {user:'line:'+data.sub,name:data.name.trim()}
}
export default {
  async fetch(req,env,ctx){
    const url=new URL(req.url),path=url.pathname
    if(path==='/'&&req.method==='GET')return new Response(SHELL,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://static.line-scdn.net; connect-src 'self' https://*.line.me https://*.line-scdn.net; base-uri 'none'; form-action 'self'"}})
    if(path==='/api/line/config'&&req.method==='GET')return reply({liffId:hasLogin(env)?env.LIFF_ID:'',incomplete:!hasLogin(env)&&!!(env.LIFF_ID||env.LINE_LOGIN_CHANNEL_ID)})
    if(req.method!=='POST')return reply({},404)
    try{
      if(path==='/api/line/webhook')return await webhook(req,env,ctx)
      if(path!=='/api/club'&&path!=='/api/pdf')return reply({},404)
      if(req.headers.has('origin')&&req.headers.get('origin')!==url.origin)return reply({},403)
      const token=req.headers.get('x-table-user')||'',invite=req.headers.get('x-invite')||''
      if(!/^[a-f0-9]{32}$/.test(token))return reply({},403)
      const lineRequest=!!invite||req.headers.has('x-line-id-token')
      if(lineRequest&&!hasLogin(env)&&(env.LIFF_ID||env.LINE_LOGIN_CHANNEL_ID||req.headers.has('x-line-id-token')))
        return reply({error:'LINE 登入設定不完整，請聯絡屋主。'},503)
      const profile=lineRequest&&hasLogin(env)?await verifyLine(req,env):null
      if(lineRequest&&env.LINE_TEST_USER_ID&&profile?.user!=='line:'+env.LINE_TEST_USER_ID)return reply({error:'單人測試期間，網站只接受屋主和指定的 LINE 測試者登入。'},403)
      const user=profile?.user||'web:'+token
      const owner=env.NODE_SERVICE?null:req.headers.get('oai-authenticated-user-id')
      const adminOf=s=>!lineRequest&&!!(env.LOCAL_ADMIN || (env.ADMIN_KEY&&req.headers.get('x-admin')===env.ADMIN_KEY) || (owner && owner===(env.SITE_OWNER_ID||s.owner)))
      const allowed=s=>invite?invite===s.invite:profile?!!D.actor(s,user):adminOf(s)
      if(path==='/api/pdf'){
        if(!await txn(env,s=>({readOnly:true,value:allowed(s)})))return reply({},403)
        const bytes=await readLimited(req,5242880)
        let t
        try{t=await D.R.extract(bytes)}catch{return reply({error:'無法讀取電子明細，請改用含文字的 PDF。'},422)}
        const order=D.R.parse(t)
        return reply({order})
      }
      const a=JSON.parse(new TextDecoder().decode(await readLimited(req,100000)))
      const data=await txn(env,s=>{
        // Only an authenticated visitor of the initial owner-private Site may initialize ownership.
        const init=!lineRequest&&owner&&!s.owner&&!env.SITE_OWNER_ID&&!env.ADMIN_KEY&&a.type==='load'&&!invite
        if(init)s.owner=owner
        const admin=adminOf(s)&&!invite
        D.upgrade(s)
        if(!allowed(s))return {readOnly:true,value:null}
        const previous=profile&&invite&&D.actor(s,'web:'+token)
        const bind=a.type==='bindLine'
        if(bind&&(!previous||previous.kind!=='web'||previous.id!==a.member||D.actor(s,user)))
          throw Error('會員狀態已變更，請重新登入。')
        if(previous&&!D.actor(s,user)){
          if(!bind){
            if(a.type!=='load')throw Error('請先確認綁定。')
            return {readOnly:true,value:{pendingLink:{id:previous.id,name:previous.name,lineName:profile.name}}}
          }
          // Preserve member/seat IDs used by payments, claims, orders and aliases.
          D.rebind(s,previous,user,profile.name)
          D.register(s,user,profile.name,'line')
        }
        const changed=!!profile&&D.actor(s,user)?.name!==profile.name
        if(changed)D.register(s,user,profile.name,'line')
        const result=bind?'已綁定 LINE':a.type==='load'?'':D.apply(s,a,user,admin)
        return {readOnly:a.type==='load'&&!init&&!changed,value:{...D.view(s,user,admin),result,lineTest:!!env.LINE_TEST_USER_ID,lineEnabled:hasLogin(env),connected:admin&&!!(env.LINE_CHANNEL_SECRET&&env.LINE_CHANNEL_ACCESS_TOKEN&&(env.LINE_ADMIN_USER_ID||env.LINE_TEST_USER_ID))}}
      })
      if(data?.admin&&env.LOCAL_LINE_SETUP)data.localLineSetup=true
      return data?reply(data):reply({error:profile&&!invite?'此 LINE 尚未加入，請先使用屋主的活動邀請連結。':'請使用有效的活動邀請連結。'},403)
    }catch(e){return reply({error:/[\u3400-\u9fff]/.test(e.message)?e.message:'要求無法完成，請重新整理再試。'},400)}
  }
}
