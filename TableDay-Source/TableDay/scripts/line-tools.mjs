import {spawn} from 'node:child_process'
import {tableDay} from '../dist/test-lib.mjs'
import path from 'node:path'
import fs from 'node:fs'

export const webhook='/api/line/webhook'
export class SetupError extends Error {}
export function credentials(fields) {
  const read=k=>typeof fields?.[k]==='string'?fields[k].trim():''
  const secret=read('secret'), token=read('token'), tester=read('tester')
  if(!/^[\da-f]{32}$/i.test(secret))throw new SetupError('請確認 Channel secret 是 Basic settings 的 32 碼字串。')
  if(!/^U[0-9a-f]{32}$/.test(tester))throw new SetupError('Your user ID 需為 U 加 32 位小寫十六進位字元，請勿使用 @ 開頭的官方帳號。')
  if(!/^[!-~]{20,4096}$/.test(token)||token===secret||token===tester||token.startsWith('Bearer '))throw new SetupError('請貼上完整的 Channel access token，勿加上 Bearer 或換行。')
  return {LINE_CHANNEL_SECRET:secret,LINE_CHANNEL_ACCESS_TOKEN:token,LINE_TEST_USER_ID:tester}
}
export function endpointFor(value){
  const input=typeof value==='string'?value.trim():''
  if(!input)return ''
  try{return tableDay().lineEndpoint(input)}catch(e){throw new SetupError(e.message)}
}

// The only POST allowed from the connection check is an empty webhook test via LINE.
// Never follow redirects with a bearer token or contact the entered hostname ourselves.
export function lineClient(config, transport=fetch){
  const base='https://api.line.me/v2/bot/'
  async function api(route,endpoint){
    const headers={Authorization:'Bearer '+config.LINE_CHANNEL_ACCESS_TOKEN}
    const init={headers,method:'GET',redirect:'error',signal:AbortSignal.timeout(12000)}
    if(endpoint){
      headers['Content-Type']='application/json'
      Object.assign(init,{method:'POST',body:JSON.stringify({endpoint})})
    }
    let response
    try{response=await transport(base+route,init)}
    catch{throw new SetupError('連不到 LINE，請檢查網路連線後重試。')}
    if(response.status===401||response.status===403)throw new SetupError('LINE 未授權。請確認 Channel access token 有效，並檢查頻道的 IP 限制。')
    if(response.status===429)throw new SetupError('LINE 暫時限制查詢次數，請稍後再試。')
    if(!response.ok)throw new SetupError('LINE 回傳 HTTP '+response.status+'。請確認頻道設定後重試。')
    try{return await response.json()}catch{throw new SetupError('LINE 回覆格式異常，請稍後再試。')}
  }
  return {
    async identify(){
      const b=await api('info')
      if(!/^U[0-9a-f]{32}$/.test(b.userId)||!b.basicId||!b.displayName)throw new SetupError('無法取得官方帳號資料，請確認 Messaging API 頻道。')
      if(b.userId===config.LINE_TEST_USER_ID)throw new SetupError('測試者填到了機器人本身。請改用個人 Your user ID。')
      return {id:b.userId,name:b.displayName,basic:b.basicId}
    },
    async profile(){
      const user=config.LINE_TEST_USER_ID
      try{const p=await api('profile/'+user);return p.userId===user&&!!p.displayName}
      catch{return false}
    },
    async inspect(){
      try{
        const data=await api('channel/webhook/endpoint')
        return {endpoint:data.endpoint||'',active:data.active===true}
      }catch{return null}
    },
    async test(endpoint){
      if(!endpoint||endpointFor(endpoint)!==endpoint)throw new SetupError('請先建立或指定 Webhook 網址。')
      const result=await api('channel/webhook/test',endpoint)
      if(result.success!==true||result.statusCode!==200){
        if(result.statusCode===401)throw new SetupError('簽章未通過。請比對 Channel secret，並確認代理保留原始本文及 x-line-signature。')
        if(result.statusCode===403)throw new SetupError('請確認 Channel secret 和 access token 來自同一個頻道。')
        throw new SetupError('LINE 測試未通過'+(Number.isInteger(result.statusCode)?'（HTTP '+result.statusCode+'）':'')+'。請確認 HTTPS 代理指向本機接收埠並稍後重試。')
      }
    }
  }
}

// Optional, user-initiated Cloudflare Quick Tunnel. Only the webhook port is exposed.
export function cloudflared(){
  const name=process.platform==='win32'?'cloudflared.exe':'cloudflared'
  const dirs=(process.env.PATH||'').split(path.delimiter)
  if(process.platform==='win32')for(const dir of [process.env.ProgramFiles,process.env['ProgramFiles(x86)']]){
    if(dir)dirs.unshift(path.join(dir,'cloudflared'))
  }
  for(const entry of dirs){
    const dir=entry.replace(/^"|"$/g,'')
    if(!path.isAbsolute(dir)||path.resolve(dir)===process.cwd())continue
    const exe=path.join(dir,name)
    try{if(fs.statSync(exe).isFile())return exe}catch{}
  }
  return ''
}
export async function quickTunnel(port,onClose,signal){
  const bin=cloudflared()
  if(!bin)throw new SetupError('尚未找到 cloudflared。請依下方說明安裝後重新啟動設定工具，或使用自己的 HTTPS 網域。')
  const child=spawn(bin,['tunnel','--url','http://127.0.0.1:'+port],{
    windowsHide:true,stdio:['ignore','pipe','pipe'],shell:false
  })
  const stop=()=>{if(child.exitCode===null&&!child.killed)child.kill()}
  signal?.addEventListener('abort',stop,{once:true})
  const url=await new Promise((resolve,reject)=>{
    let output='',started=false
    const timer=setTimeout(()=>{if(!started){stop();reject(new SetupError('建立臨時網址逾時，請檢查網路後重試。'))}},35000)
    function read(bytes){
      if(started)return
      output=(output+bytes.toString()).slice(-4096)
      const match=output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i)
      if(match){started=true;clearTimeout(timer);resolve(match[0])}
    }
    child.stdout.on('data',read)
    child.stderr.on('data',read)
    const ended=()=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',stop)
      if(started)onClose()
      else reject(new SetupError('臨時通道無法啟動。請檢查 cloudflared、既有設定及網路。'))
    }
    child.once('error',ended)
    child.once('exit',ended)
  })
  return {url,stop}
}
