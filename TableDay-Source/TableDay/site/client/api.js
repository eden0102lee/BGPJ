// Shared by the member site and the back office.
const ROUNDS=600000
let pdfTools
const loadReceiptPdf=()=>pdfTools
async function loadPdfTools(){pdfTools??=(await import('/pdf.js')).default()}
// Only known reads get a deadline. Never automatically resend a mutation.
const readDeadline=12000
const boundedRead=(path,body)=>['auth/status','auth/invite','auth/salt'].includes(path)||path==='club'&&['load','history'].includes(body.type)
async function post(path,body={}){
  const controller=boundedRead(path,body)&&typeof AbortController==='function'?new AbortController():null
  const timer=controller?setTimeout(()=>controller.abort(),readDeadline):null
  try{
    let res,data
    try{
      res=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),...(controller?{signal:controller.signal}:{})})
      data=await res.json()
    }catch(error){
      if(controller?.signal.aborted)throw Error('讀取逾時，請確認網路後再試。')
      if(res&&!res.ok)throw Object.assign(Error('系統暫時無法處理，請稍後再試。'),{status:res.status})
      throw Error(boundedRead(path,body)?'連線中斷，請確認網路後再試。':'連線中斷，操作結果尚未確認。請先重新讀取資料核對是否成功，勿重複送出。')
    }
    if(!res.ok)throw Object.assign(Error(data.error||'系統暫時無法處理，請稍後再試。'),{status:res.status})
    return data
  }finally{if(controller)clearTimeout(timer)}
}
const bytesHex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
// The password never leaves the browser. Only this slow, salted result is sent.
async function stretch(password,salt,rounds=ROUNDS){
  if(!globalThis.crypto?.subtle)throw Error('請使用 HTTPS 網址登入。')
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password.normalize('NFKC')),'PBKDF2',false,['deriveBits'])
  return bytesHex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:rounds,salt:Uint8Array.from(salt.match(/../g),x=>parseInt(x,16))},key,256))
}
async function proofFor(username,password){
  const {salt,rounds}=await post('auth/salt',{username})
  return stretch(password,salt,rounds)
}
async function newPassword(v,name=v.username||''){
  if(v.password.length<10)throw Error('密碼至少需要 10 個字元。')
  if(v.password!==v.again)throw Error('兩次輸入的密碼不同。')
  if(new Set(v.password).size<5||name.length>2&&v.password.toLowerCase().includes(name.toLowerCase()))throw Error('密碼太容易猜到，請避免重複字元或包含帳號。')
  const salt=bytesHex(crypto.getRandomValues(new Uint8Array(16)))
  return {salt,proof:await stretch(v.password,salt)}
}
const stampTime=ms=>ms?new Date(ms+28800000).toISOString().slice(0,16).replace('T',' '):''
