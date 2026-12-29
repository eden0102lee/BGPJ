// Text-only Uber Eats receipt processing. Never persist the PDF or its payment/address page.
function receiptTools(){
  const fail = text => {throw Error(text)}
  // Keep letters and meaningful joiners intact; PDF direction/format marks are not diner-name content.
  const normalizeText=value=>String(value).normalize('NFKC').replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,'')
  // Capture the complete numeric token, including malformed grouping or extra decimal digits,
  // before validating it. Never silently truncate fractional cents or choose between prices.
  const money=/(?:\(\s*)?(?:[-−+]\s*)?(?:NT\s*)?\$\s*(?:[-−+]\s*)?[\d,]+(?:\.\d*)?(?:\s*\))?/i
  const currencyLead=/^\s*(?:\(\s*)?(?:[-−+]\s*)?(?:NT\s*)?\$/i
  const moneyError=()=>fail('金額格式有誤，請核對第一頁明細或改用手動新增。')
  function cents(v){
    const m=String(v).trim().match(/^(\()?\s*([-−+])?\s*(?:NT\s*)?\$\s*([-−+])?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(\))?$/i)
    if(!m||!!m[1]!==!!m[5]||m[2]&&m[3]||m[1]&&(m[2]||m[3]))moneyError()
    const [whole,fraction='']=m[4].replace(/,/g,'').split('.')
    const n=Number(whole)*100+Number(fraction.padEnd(2,'0'))
    if(!Number.isSafeInteger(n)||n>100000000)moneyError()
    return n*(m[1]||/[-−]/.test(m[2]||m[3]||'')?-1:1)
  }
  function moneyIn(text){
    const matches=[...text.matchAll(new RegExp(money.source,'gi'))]
    if(matches.length>1)fail('同一列有多個金額，請核對哪個是實付明細，或改用手動新增。')
    const m=matches[0]
    if(!m)return null
    const before=text.slice(0,m.index),after=text.slice(m.index+m[0].length)
    if(/[($]$/.test(before)||/^[\d.,)]/.test(after)||/^\s+[\d,]+(?:\.\d+)?(?:\s|$)/.test(after)||before.includes('$')||after.includes('$'))moneyError()
    cents(m[0])
    return m
  }
  function parse(raw){
    let cleaned=normalizeText(raw).split(/(?:^|\n)\s*(?:款項|付款方式|訂單詳細資訊|Payments?|Order details)\s*(?:\n|$)/im)[0]
    const lines=cleaned.split(/\r?\n/).map(x=>x.replace(/[ \t]+/g,' ').trim()).filter(Boolean)
    const flat=lines.join('\n')
    const d=flat.match(/(20\d\d)\s*(?:年|[/.-])\s*(\d{1,2})\s*(?:月|[/.-])\s*(\d{1,2})/)
    const time=flat.match(/(上午|下午)?\s*(\d{1,2})\s*:\s*(\d\d)/)
    const date=d?d[1]+'-'+d[2].padStart(2,'0')+'-'+d[3].padStart(2,'0'):''
    const clock=time?String(time[1]?(+time[2]%12+(time[1]==='下午'?12:0)):+time[2]).padStart(2,'0')+':'+time[3]:''
    const shop=flat.match(/以下是您在\s*([\s\S]{1,90}?)\s*訂購的(?:電子)?明細/)?.[1].replace(/\s+/g,' ').trim()||''
    const greeting=flat.match(/(?:^|\n)([^\n$]{1,30})[,，]\s*感謝您的訂單/)?.[1]?.trim()
    if(!date || !shop || !/總計/.test(flat))fail('找不到 Uber Eats 訂單日期、店家或總計。請使用含文字的繁中電子明細 PDF，也可以貼上第一頁文字。')
    const idx=lines.findIndex(x=>/^(?:訂單)?總計/.test(x.replaceAll(' ','')))
    const end=lines.findIndex(x=>/^(?:餐點|訂單|商品)?小計(?:金額)?/.test(x.replaceAll(' ','')))
    function amount(i){
      if(i<0)return null
      const m=moneyIn(lines[i])||(currencyLead.test(lines[i+1]||'')&&moneyIn(lines[i+1]))
      return m ? cents(m[0]):null
    }
    const total=amount(idx), subtotal=amount(end)
    if(total==null||subtotal==null||idx<0||end<=idx||total<0)fail('無法核對總計或餐點小計，請檢查電子明細。')
    const names=[], items=[], fees=[]
    let current='',pending=[],start=idx+1
    function plausible(s){return s && s.length<=36 && !/[,$，:：]/.test(s)&&!/(?:優惠|獎勵|已使用|節省|細麵|粗麵|加辣|不要|感謝|總計|訂單|小計|^[-\d]+$|^Uber One)/i.test(s)}
    for(let i=start;i<end;i++){
      const row=lines[i]
      if(/(?:已使用|優惠和其他獎勵|Uber One)/i.test(row)||currencyLead.test(row)){pending=[];continue}
      let qty=row.match(/^(\d{1,3})\s*(?:[x×]\s*)?(.+)$/i)
      if(!qty||!+qty[1]){pending.push(row);continue}
      let s=qty[2],m=moneyIn(s)
      while(!m&&i+1<end&&s.length<130&&!/^\d+\s+[^\d]/.test(lines[i+1])){s+=' '+lines[++i];m=moneyIn(s)}
      if(!m){pending.push(row);continue}
      if(i+1<end&&currencyLead.test(lines[i+1])&&moneyIn(lines[i+1]))fail('同一餐點附近有多個金額，請核對明細或改用手動新增。')
      const candidate=pending.at(-1)?.replace(/\s*\(\s*(?:您|你|You)\s*\)\s*$/i,'').trim()
      if(plausible(candidate)&&!(/^(?:加|去|少|多|免|微|不|半|正常|大辣|小辣|中辣|無糖|全糖|要蔥|熱的|冰的)/.test(candidate)&&current&&pending.length===1))current=candidate
      const label=s.slice(0,m.index).trim()
      if(!label||label.length>160)fail('有餐點未能辨識，請檢查第一頁文字。')
      if(!current)current='未指定'
      if(!names.includes(current))names.push(current)
      items.push({name:current,label,qty:+qty[1],amount:cents(m[0])})
      pending=[]
    }
    if(!items.length)fail('找不到餐點，請使用含文字的 Uber Eats 電子明細。')
    if(names.length===1&&names[0]==='未指定'&&greeting)items.forEach(x=>x.name=greeting)
    if(items.reduce((s,i)=>s+i.amount,0)!==subtotal)fail('餐點加總和小計不符，已暫停匯入，請檢查餐點文字。')
    for(let i=end+1;i<lines.length;i++){
      const label=lines[i].split(money)[0].replace(/\s/g,'')
      // An explicitly labelled savings summary is not a second discount line.
      if(/^(?:已使用)?UberOne優惠和其他獎勵$/i.test(label))continue
      if(!/^(?:外送|運送|服務|小額|少量|訂單|會員|優先|折扣|優惠|促銷|折抵|折價|小費|稅|調整|其他|平台|Uber|包裝|自取|現金|活動|回饋|餐點|兌換|折價券)/i.test(label))continue
      const n=amount(i)
      if(n!=null && label.length<38)fees.push({label,amount:n})
    }
    if(subtotal+fees.reduce((s,f)=>s+f.amount,0)!==total)fail('附加費或折扣與實付總計不符，請檢查明細。未重複扣除 Uber One 的優惠摘要。')
    return {date,clock,shop,items,fees,total,subtotal}
  }
  // Largest remainder, stable by receipt order. Use dollars when possible, cents otherwise.
  function split(order,method='equal'){
    const rows=[]
    for(const item of order.items){
      let r=rows.find(x=>x.name===item.name)
      if(!r){r={name:item.name,items:[],base:0};rows.push(r)}
      r.items.push(item);r.base+=item.amount
    }
    if(!rows.length)fail('請先新增餐點。')
    const unit=[order.total,...rows.map(r=>r.base)].every(n=>n%100===0)?100:1
    const sum=rows.reduce((s,r)=>s+r.base,0)
    let extra=(order.total-sum)/unit
    const prop=method==='ratio'||(extra<0&&rows.some(r=>r.base/unit<Math.ceil(-extra/rows.length)))
    const weights=rows.map(r=>prop&&sum?r.base:1),den=weights.reduce((a,b)=>a+b,0)
    rows.forEach((r,i)=>{const v=Math.abs(extra)*weights[i]/den;r.part=Math.floor(v);r.frac=v-r.part})
    let left=Math.abs(extra)-rows.reduce((a,r)=>a+r.part,0)
    for(let r of [...rows].sort((a,b)=>b.frac-a.frac).slice(0,left))r.part++
    for(const r of rows){r.fee=r.part*Math.sign(extra)*unit;r.amount=r.base+r.fee;delete r.frac;delete r.part}
    return rows
  }
  async function extract(data){
    if(!data?.length||data.length>5*1024*1024||!new TextDecoder().decode(data.slice(0,10)).includes('%PDF-'))fail('請傳送 5 MB 內的 PDF 電子明細。')
    const {getDocument}=loadReceiptPdf()
    const task=getDocument({data,disableFontFace:true,useSystemFonts:false,verbosity:0,isEvalSupported:false,useWasm:false,stopAtErrors:true,maxImageSize:1,disableAutoFetch:true,isOffscreenCanvasSupported:false})
    try{
      const doc=await task.promise
      if(doc.numPages>12)fail('收據頁數超過 12 頁。')
      let text=''
      for(let i=1;i<=doc.numPages;i++){
        const page=await doc.getPage(i), {items}=await page.getTextContent()
        const rows=[]
        for(const piece of items){
          if(!piece.str?.trim())continue
          let y=piece.transform[5],x=piece.transform[4],sz=Math.abs(piece.height||10)
          let r=rows.find(a=>Math.abs(a.y-y)<=Math.max(1.5,Math.min(a.sz,sz)*.4))
          if(!r){r={y,sz,items:[]};rows.push(r)}
          r.items.push({x,w:piece.width,sz,str:piece.str})
        }
        for(const line of rows.sort((a,b)=>b.y-a.y)){
          let last=null,row=''
          for(const p of line.items.sort((a,b)=>a.x-b.x)){
            if(last&&p.x-last.x-last.w>Math.min(last.sz,p.sz)*.17)row+=' '
            row+=p.str;last=p
          }
          if(/^\s*(款項|付款方式|Payments?|訂單詳細資訊)\s*$/i.test(normalizeText(row)))return text
          text+=row.trim()+'\n'
        }
        if(/(?:餐點|訂單|商品)?小計(?:金額)?/.test(text)&&i<doc.numPages){
          try{parse(text);return text}catch{}
        }
      }
      return text
    }finally{await task.destroy()}
  }
  return {parse,split,extract,normalizeText}
}
