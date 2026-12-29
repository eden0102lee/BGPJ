import './scripts/build.mjs'
import {spawn} from 'node:child_process'
const {launch}=await import('./scripts/line-local.mjs')
try{
  const server=await launch()
  const url=server.origin+'/setup'
  console.log('揪一桌 · LINE 私訊單人測試\n本機設定頁 '+url)
  console.log('請勿轉送 8788。接收埠只在你啟動測試後開放。按 Ctrl+C 結束。')
  if(process.argv.includes('--open')&&process.platform==='win32'){
    const child=spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'})
    child.on('error',()=>console.log('請手動開啟本機設定頁。'))
    child.unref()
  }
  for(const signal of ['SIGINT','SIGTERM','SIGBREAK'])process.once(signal,()=>{server.close();process.exit(0)})
  process.once('exit',server.close)
}catch(e){
  console.error(e.code==='EADDRINUSE'?'本機埠 8788 已在使用中，請確認是否已啟動設定工具。':'啟動失敗，請確認 Node.js 版本及目錄權限。')
  process.exitCode=1
}
