// Completely fictitious data; never use or check in an actual member's receipt.
// Generate PDF bytes in-memory with a Unicode CMap, no fonts/dependencies or network.
// This is a text-extraction fixture, not a visually accurate receipt template.
export const receiptRows=[
  '2026 年 10 月 18 日',
  '下午 6:21',
  '測試甲，感謝您的訂單',
  '以下是您在虛構餐館訂購的電子明細。',
  '總計 $1,024.00',
  '$45.00',
  '已使用 Uber One 優惠和其他獎勵',
  '測試甲 (您)',
  '1 測試牛肉麵 $200.00',
  '加辣',
  '1 測試豆花 $170.00',
  '測試乙',
  '1 測試雞肉麵 $310.00',
  '測試丙',
  '1 測試素食麵 $310.00',
  '餐點小計金額 $990.00',
  '外送費 $10.00',
  '服務費 $69.00',
  '外送費優惠 -$10.00',
  '會員獎勵 -$35.00',
  '款項',
  '虛構付款資料（不是實際資訊）',
  '訂單詳細資訊',
  '虛構地址（不是實際資訊）',
]

const hex=s=>Array.from(s,c=>{
  const n=c.codePointAt(0)
  if(n>0xffff)throw new Error('Fixture only supports BMP characters')
  return n.toString(16).padStart(4,'0').toUpperCase()
}).join('')
const stream=v=>`<< /Length ${Buffer.byteLength(v,'ascii')} >>\nstream\n${v}\nendstream`
export function syntheticReceiptPdf(rows=receiptRows,extraPages=[]){
  const pages=[rows,...extraPages]
  const codes=[...new Set(pages.flat().join(''))].map(hex)
  const pairs=Array.from({length:Math.ceil(codes.length/100)},(_,i)=>{
    const block=codes.slice(i*100,i*100+100)
    return `${block.length} beginbfchar\n${block.map(code=>`<${code}> <${code}>`).join('\n')}\nendbfchar`
  }).join('\n')
  const cmap=`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /FixtureUnicode def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${pairs}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`
  const pageIds=pages.map((_,i)=>7+i*2)
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map(id=>id+' 0 R').join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /SyntheticFixture /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 6 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /SyntheticFixture /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 5 0 R /CIDToGIDMap /Identity /DW 1000 >>',
    '<< /Type /FontDescriptor /FontName /SyntheticFixture /Flags 4 /FontBBox [0 -200 1000 1000] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 850 /StemV 80 >>',
    stream(cmap),
  ]
  for(let i=0;i<pages.length;i++){
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F0 3 0 R >> >> /Contents ${pageIds[i]+1} 0 R >>`)
    const content=pages[i].flatMap((row,j)=>{
      const y=740-j*23
      // Render amount in a separate right-hand text column to exercise row reconstruction.
      const [_,label,amount]=row.match(/^(.*?)\s+(-?\$[\d,.]+)$/)||[]
      const text=(v,x)=>`BT /F0 10 Tf 1 0 0 1 ${x} ${y} Tm <${hex(v)}> Tj ET`
      return label?[text(label,40),text(amount,450)]:[text(row,40)]
    }).join('\n')
    objects.push(stream(content))
  }
  let pdf='%PDF-1.4\n'
  const offsets=[0]
  for(let i=0;i<objects.length;i++){
    offsets.push(pdf.length)
    pdf+=`${i+1} 0 obj\n${objects[i]}\nendobj\n`
  }
  const start=pdf.length
  pdf+=`xref\n0 ${offsets.length}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return Uint8Array.from(Buffer.from(pdf,'ascii'))
}
