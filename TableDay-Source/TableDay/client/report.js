// Public monthly reporting uses only the aggregates already returned by monthReport.
// Neither personal payment records, activity titles nor expense descriptions are exported.
function venueReportTools(categories){
  const labels=[...categories]
  const month=v=>typeof v==='string'&&/^20\d\d-(0[1-9]|1[0-2])$/.test(v)
  const monthLabel=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v)
  const fields=[['入場費實收','paid'],['實際支出','spent'],['結餘','net'],['本月預算（上月實收入場費）','budget']]
  function selection(reports,current,preferred=''){
    if(!month(current.month))return {months:[],selected:''}
    const months=[...new Set([current.previousMonth,...Object.keys(reports||{})].filter(m=>month(m)&&m<current.month))].sort().reverse()
    return {months,selected:months.includes(preferred)?preferred:months.includes(current.previousMonth)?current.previousMonth:months[0]||''}
  }
  function comparison(current,previous){
    return fields.map(([label,key])=>{
      const a=current[key],b=previous?.[key]
      return {label,current:a,previous:b,difference:Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&Number.isSafeInteger(a-b)?a-b:null}
    })
  }
  const text=v=>'"'+String(v).replaceAll('"','""')+'"'
  function amount(n){
    if(!Number.isSafeInteger(n))throw Error('公開報表金額不完整，請重新載入或請屋主核對。')
    const abs=Math.abs(n)
    return (n<0?'-':'')+Math.floor(abs/100)+'.'+String(abs%100).padStart(2,'0')
  }
  function csv(current,previous){
    const reports=[current,...(previous?[previous]:[])]
    const header=['月份','預算基礎月份','項目','分類','比例（%）','金額（新臺幣元）'].map(text).join(',')
    const rows=[]
    for(const r of reports){
      if(!month(r.month)||!monthLabel(r.previousMonth)||!Array.isArray(r.cats)||r.cats.length!==labels.length)throw Error('公開報表格式不完整，請重新載入。')
      const row=(item,category,ratio,cents)=>rows.push([text(r.month),text(r.previousMonth),text(item),text(category),ratio,amount(cents)].join(','))
      for(const [label,key] of fields)row(label,'合計','',r[key])
      row('上月盈餘','合計','',r.previousNet)
      row('上月實際支出','合計','',r.previousSpent)
      r.cats.forEach((c,i)=>{
        if(!Number.isInteger(c.ratio)||c.ratio<0||c.ratio>100)throw Error('公開報表預算比例不完整，請重新載入。')
        row('預算分配',labels[i],c.ratio,c.plan)
        row('實際支出',labels[i],'',c.spent)
      })
    }
    return '\ufeff'+[header,...rows].join('\r\n')+'\r\n'
  }
  return {selection,comparison,csv}
}
