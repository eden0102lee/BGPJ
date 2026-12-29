const icons={
tree:'M12 2l5 6h-3l5 6h-4l4 5H5l4-5H5l5-6H7zM12 19v3',
grid:'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v4m10-4v4M3 10h18M7 14h2m3 0h2m-7 3h2',
wallet:'M19 8V5.5A1.5 1.5 0 0 0 17.5 4H6a3 3 0 0 0 0 6h15v10H6a3 3 0 0 1-3-3V7m18 6h-5v4h5',
food:'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-3 1-5 5-5 10h5',
receipt:'M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5L15 21l-3-1.5L9 21l-2-1.5L5 21zM9 9h6m-6 4h6m-6 4h3',
time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
pin:'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
users:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0M17 4a4 4 0 0 1 0 7m1 4q4 1 4 6',
plus:'M5 12h14M12 5v14',close:'M6 6l12 12M18 6L6 18',left:'M15 6l-6 6 6 6',right:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',check:'M5 12l4 4L19 6',
search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M16 16l5 5',
upload:'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
copy:'M9 9h12v12H9zM5 15H3V3h12v2',
share:'M7 11l9-5m-9 7 9 5M8 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
edit:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
trash:'M4 6h16M6 6l1 15h10l1-15M10 10v7m4-7v7M9 6V3h6v3',
send:'M21 3 3 10l7 4 4 7zM10 14 21 3',refresh:'M20 4v6h-6m6 0a8.6 8.6 0 1 0-1 7',
coin:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M15 8h-4a2 2 0 1 0 0 4h2a2 2 0 1 1 0 4H9m3 2V6',
clip:'M21 11 12 20a6 6 0 1 1-8-9l9-9a4 4 0 0 1 6 6L10 17a2 2 0 1 1-3-3l8-8',
list:'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.1',
filter:'M3 7h8m4 0h6M3 17h3m4 0h11M11 5h4v4h-4zM6 15h4v4H6z',
user:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2'
}
function ic(k,size=19){
  if(k==='line')return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><path fill="#06bf58" d="M30 14C30 7.6 23.8 2.5 16 2.5S2 7.6 2 14c0 5.7 4.8 10 11.4 11.2 2 .5 0 4.6 1.6 4.3C17.5 29 30 21.5 30 14Z"/><text x="16" y="17.4" text-anchor="middle" font-size="9" font-family="Arial" font-weight="900" fill="white">LINE</text></svg>`
  return `<svg aria-hidden="true" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="${icons[k]||''}"/></svg>`
}
const logo=`<svg aria-hidden="true" width="40" height="42" viewBox="0 0 48 48"><g transform="rotate(-9 24 24)" stroke="#143e32" stroke-width="2.6" stroke-linejoin="round"><path d="M4 13Q4 10 8 9L24 3Q27 2 30 4L43 12Q45 13 45 17V32Q45 35 42 37L27 45Q25 46 22 45L7 38Q4 37 4 33Z" fill="#148054"/><path d="M5 12 24 21 44 13 28 4Q26 2 22 4Z" fill="#b1eb78"/><path d="M5 12 24 21 24 45 6 37Z" fill="#2cab73"/><g fill="white" stroke="none"><circle cx="10" cy="23" r="2.7"/><circle cx="18.5" cy="34" r="2.7"/><circle cx="30" cy="35" r="2.6"/><circle cx="35" cy="29" r="2.6"/><circle cx="40" cy="23" r="2.6"/></g><ellipse cx="24" cy="12" rx="4" ry="2.7" fill="#143e32" stroke="none"/></g></svg>`
const scene=`<svg class="scene" viewBox="0 0 650 230" fill="none" aria-hidden="true" preserveAspectRatio="xMaxYMax meet">
<defs><pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.05" fill="#238455" opacity=".25"/></pattern></defs>
<g fill="#fff" opacity=".85"><path d="M122 80c0-12 12-16 20-12 2-24 37-25 40-2 12-5 24 3 23 14zM532 57c2-10 11-14 19-11 7-22 35-18 37 3 9-6 21 0 22 8zM11 157c2-9 9-14 18-10 6-19 31-17 33 1 7-5 16-1 18 9z"/></g>
<path d="M13 230q73-110 167-82 100 29 141 2t126-17q106 21 203-31v128Z" fill="#b3e3b8"/>
<path d="M20 230q84-76 198-52c146 30 229 24 320-27q73-38 112-26v105Z" fill="#86d19e"/>
<path d="M371 224Q474 156 650 134v96Z" fill="url(#dots)"/>
<g stroke="#163e33" stroke-linejoin="round" stroke-linecap="round">
<path d="M21 228 156 182 519 163 634 228Z" fill="#f7f5d8" stroke-width="3"/>
<path d="M24 229 150 188l391-8 94 50" fill="#fffdf0"/>
<path d="M87 229 197 183m27 45 56-49m225 50-49-54m-86 53-6-53m-266 28 472-4" stroke-width="2"/>
<path d="m90 228 65-25 97-1-31 26zM369 228l-3-27 108-1 30 28zM140 200l45-15 92-2-20 17z" fill="#91dcb8" stroke="none"/>
<path d="M264 180q104 25 288 18l22 32H236Z" fill="#205641" opacity=".16" stroke="none"/>
<g stroke-width="3.4">
<g transform="rotate(17 488 112)"><rect x="448" y="65" width="82" height="116" rx="10" fill="#edeacb"/><rect x="455" y="61" width="82" height="116" rx="10" fill="#fdfcee"/><rect x="463" y="69" width="66" height="100" rx="6" fill="#4d9d84" stroke-width="2.5"/><path d="M496 87l8 19 19 8-19 10-8 19-9-19-17-10 17-8Z" fill="#ffdf66"/><path d="M471 79v9m-4-4h8m47 67v9m-4-4h8" stroke="#fff"/></g>
<g transform="rotate(-15 190 157)"><rect x="152" y="111" width="73" height="95" rx="10" fill="#fa967c"/><rect x="149" y="106" width="74" height="95" rx="9" fill="#fffbe7"/><path d="M184 133c-16-20-34 4-17 17l17 17 18-18c15-14-4-34-18-16Z" fill="#ef765f"/><path d="M160 120v3m52 61v3"/></g>
<ellipse cx="333" cy="208" rx="109" ry="10" stroke="none" fill="#346747" opacity=".3"/>
<g fill="#193b30" stroke-width="4"><path d="M317 161q-14 20-19 29l-14-2-10 16 29 4q13-13 26-39M370 154q6 19 19 28l22-14 9 10-31 21q-26-6-38-27"/></g>
<path d="M278 188q-22-5-24 7-1 7 21 10l24 2 1-13-11-8zM389 185q11-18 18-18 14-3 17 7l-27 23-10-6z" fill="#fffce7"/>
<path d="M270 125q-39 19-56-25m191-2q17 26 40-13" stroke-width="9"/>
<path d="M222 110q-17 2-22-6-13-2-12-10 1-5 10-3-15-10-7-16 4-3 14 7-5-15 3-16 6-1 9 17 5-8 10-4 6 3-1 15l2 10zM436 93q-13-13-5-19 4-4 9 4l2-17q2-8 8-4 4 3 1 15 11-12 16-6 4 4-6 13 12-4 13 3 0 8-11 11-8 8-22 6z" fill="#fffdf0"/>
<g transform="rotate(-11 332 113)">
<path d="M262 65Q262 56 277 52L355 38Q364 36 374 43l33 25q7 5 6 14l-6 73q-1 11-11 15l-33 13q-8 4-16 2l-75-13q-13-3-13-15Z" fill="#efa634"/>
<path d="M265 62 353 78l54-10-31-24q-9-8-21-6l-78 13q-9 2-12 11Z" fill="#ffed9a"/>
<path d="M260 71q0-14 14-12l79 13q14 3 13 15l-6 87q-1 13-15 11l-74-13q-12-2-12-15Z" fill="#ffda58"/>
<path d="M269 72l0 36m8-40 45 8" stroke="#fff5b8" stroke-width="5"/>
<g fill="#183c30" stroke="none"><ellipse cx="297" cy="108" rx="5.3" ry="8.2"/><ellipse cx="336" cy="114" rx="5.3" ry="8.2"/><ellipse cx="379" cy="96" rx="5.5" ry="8"/><ellipse cx="396" cy="117" rx="5.5" ry="8"/><ellipse cx="378" cy="148" rx="5.5" ry="8"/><ellipse cx="307" cy="56" rx="10" ry="4.5"/><ellipse cx="362" cy="55" rx="10" ry="4.5"/></g>
<ellipse cx="284" cy="124" rx="9" ry="5.4" fill="#f79560" stroke="none"/><ellipse cx="345" cy="133" rx="9" ry="5.4" fill="#f79560" stroke="none"/>
<path d="M301 127q12 7 28 4c-3 27-28 21-28-4Z" fill="#223e2e"/><path d="M307 141q10-7 17 0-6 8-17 0" stroke="none" fill="#f38975"/>
</g>
<g transform="rotate(9 501 171)"><path d="M480 143q-10-28 12-32 23-4 22 23l4 7q26 4 31 21 1 5-10 6l-13-1q1 15 23 33 4 5-3 8l-28 3-20-14-6 14h-48q-7-1-3-8 20-18 23-34l-19 1q-9 1-5-8 9-16 40-19Z" fill="#c75146"/>
<path d="M468 143q-10-25 9-31 22-5 24 18 1 8-3 13 30 5 33 20 1 5-6 6l-16 1q6 14 24 34 3 6-4 6h-26l-18-16-13 17h-28q-9-1-4-9 15-15 20-32h-17q-10 0-6-8 7-15 31-19Z" fill="#ff8064"/><path d="M472 134v3m15-4v3m-10 4q4 4 6-1" stroke-width="3"/>
</g>
<g transform="rotate(-13 139 202)" fill="#f8bb49"><rect x="108" y="196" width="61" height="18" rx="7"/><ellipse cx="138" cy="195" rx="30" ry="10" fill="#ffdf73"/><rect x="115" y="183" width="61" height="14" rx="6"/><ellipse cx="145" cy="182" rx="30" ry="10" fill="#ffe47a"/><ellipse cx="145" cy="182" rx="16" ry="4" stroke-width="2" fill="#efb747"/></g>
<path d="M103 101l5 12 11 5-11 4-5 13-5-13-10-4 10-5zM419 16l4 9 9 4-9 4-4 10-4-10-9-4 9-4Z" fill="#ffd351" stroke-width="2.5"/>
<path d="m219 28 8 13m-30 0 15 11m332 44 13-7m-10 21 16 1M125 155l-5-5m118 15-10 5" stroke-width="4.5"/>
<path d="m162 27 10 6-5 14-11-5zM581 172l9-11 9 6-9 13z" fill="#fa9272" stroke-width="2.6"/>
<circle cx="254" cy="26" r="4" fill="#fffbd4" stroke-width="2"/><circle cx="579" cy="73" r="4" fill="#ffdc62" stroke-width="2"/>
</g></g></svg>`

function art(n){
  const stars=Array.from({length:22},(_,i)=>`<circle cx="${(i*61+5)%190}" cy="${(i*31+3)%110}" r="${i%4===0?1.6:.85}" fill="#fff4cb"/>`).join('')
  const gem=`<path fill="#115d5c" d="m0 36 30-36h74l28 36-66 72Z"/><path fill="#8ef7dc" d="M0 36 30 0h74l28 36Z"/><path fill="#2db798" d="M0 36h132L66 108Z"/><path fill="#058471" d="M0 36h33l33 72Z"/><path fill="#006657" d="M132 36H99l-33 72Z"/><path fill="#45e1bc" d="M33 36h66l-33 72Z"/><path fill="#7aefd3" d="M33 36h66L66 0Z"/><path fill="#18b596" d="M33 36 30 0l36 0zm66 0 5-36H66Z"/><path fill="#d6fff2" d="M0 36h33L30 0Z"/><path d="M0 36h132L66 108ZM0 36 30 0h74l28 36M30 0l3 36 33 72 33-72 5-36M33 36 66 0l33 36" fill="none" stroke="#e5f8c5" stroke-width="1.6" stroke-linejoin="round"/>`
  let img=[
    `<rect width="200" height="160" fill="#123e42"/><circle cx="98" cy="83" r="92" fill="#175754"/><g stroke="#c2a358" fill="none"><circle cx="98" cy="80" r="73" stroke-width="2"/><circle cx="98" cy="80" r="65"/><path d="M99-21 200 80 99 181-2 80ZM21 0 0 23M181 0l19 23M22 160 0 138m180 22 20-22" stroke-width="2"/></g>${stars}<g transform="translate(30 46) rotate(-12) scale(.9)">${gem}</g><g fill="#ffdfa4"><path d="M155 12l4 18 13 3-13 4-4 17-4-17-13-4 13-3zM38 86l3 14 10 3-10 3-3 12-3-12-10-3 10-3z"/></g><path d="m155 126 12-17 24-2 6 21-28 19z" fill="#de7352"/><path d="m155 126 24-6-10 27z" fill="#912e3d"/><path d="m167 109 12 11 12-13z" fill="#ffbc87"/>`,
    `<rect width="200" height="160" fill="#302349"/><path fill="#604575" d="M0 68q64-24 108-9t92-6v107H0z"/><path fill="#ae6685" d="M0 99c85 10 135-39 210-22v92H0z"/>${stars}<circle cx="129" cy="63" r="47" fill="#ffdbac"/><circle cx="129" cy="63" r="42" fill="#ffebbc"/><path fill="#432b53" d="M0 110 37 92l41 16 52-10 31 9 39-20v74H0z"/><path fill="#231b3c" d="m0 98 21 15V85l5-19 4 19v31l18-19 22 16V80l-6-4 9-8v-9L89 20l2-13 4 15 16 37v8l11 11-6 4v38l17-22 18 18 18-20 32 23v44H0z"/><path fill="#936080" d="M88 27 75 67h10zm-13 52 8 6v48h-8zm19 5 15-4v52H94Z"/><circle cx="93" cy="69" r="17" fill="#16182c" stroke="#ca8c6a" stroke-width="2"/><circle cx="93" cy="69" r="12" fill="#ffc77f"/><path d="M92 59v11l7 4" fill="none" stroke="#532739" stroke-width="3"/><path d="M41 44q8-3 11 4 1-7 11-9-8 5-9 13-6-6-13-8Zm98 15q6-4 12 2 0-6 10-9-7 6-8 13-5-5-14-6Z" fill="#302349"/><g stroke="#f7b579" stroke-width="4">${[27,46,80,90,102,133,161,188].map((x,i)=>`<path d="M${x} ${i===2||i===3||i===4?99:123}v11"/>`).join('')}</g><path d="M0 127q13 3 24 15 33-16 57-5t68-8q30-7 51 6v26H0Z" fill="#19172f"/>`,
    `<rect width="200" height="160" fill="#f9b553"/><circle cx="97" cy="79" r="65" fill="#ffce66"/>${stars}<g stroke="#482f39" stroke-width="3" stroke-linejoin="round"><g transform="rotate(-22 77 78)"><rect x="37" y="22" width="73" height="108" rx="9" fill="#fdf3d1"/><path fill="#ff6558" d="M73 60c-21-22-44 5 0 34 45-30 19-55 0-34z"/></g><g transform="rotate(15 126 82)"><rect x="86" y="34" width="73" height="105" rx="9" fill="#7b91d9"/><rect x="93" y="41" width="59" height="91" rx="6" fill="#242f64"/><path fill="#ffdc61" d="m122 57 7 18 20 2-16 13 4 19-16-11-17 11 5-19-15-13 19-2z"/></g><path d="m24 91 14-2-2-9m132-55 5-10m5 29 11-2M75 146l7 8m74-31 10 10 18-5" fill="none" stroke-width="5" stroke="#e65e48"/></g>`,
    `<rect width="200" height="160" fill="#f8d598"/><circle cx="62" cy="63" r="39" fill="#fff3c9"/><path fill="#c98a55" d="M0 95 40 58l41 28 43-23 30 13 46-16v100H0Z"/><path fill="#597752" d="M0 109q110-53 200-21v72H0Z"/><g fill="#f5daa1" stroke="#633f2d" stroke-width="2"><path d="M59 107V61h18l8 24 17-8V42h20v62h-7V76h36v33z"/><path d="M52 64 68 31 84 64Zm41-21 18-36 21 36zm36 32 12-28 18 28Z" fill="#aa4f3c"/></g><path fill="#364e40" d="M0 101q45-13 107 12t93-12v59H0Z"/><path fill="#d0a85a" d="M0 134q29 0 106-19t94 8v37H0Z"/><path fill="#fbe6aa" d="M112 109q-60 28-8 25t14 29h30q16-32-29-32t-7-22"/>`
  ][n]||''
  return `<svg viewBox="0 0 200 160" preserveAspectRatio="xMidYMid slice" class="art" aria-hidden="true">${img}</svg>`
}
function avatar(name,i=0){
  const c=['#ffdfac','#c8ded7','#fbc8b7','#d9ceef','#c9dafc','#f1ce96'][i%6],hair=['#573b2d','#242c31','#7d443a','#423443','#b87037','#343328'][i%6]
  return `<svg aria-hidden="true" viewBox="0 0 40 40" class="avatar"><circle cx="20" cy="20" r="20" fill="${c}"/><path d="M5 38q2-8 15-8t15 8q-15 5-30 0" fill="${['#46967e','#d68147','#fff9e3','#917ac2'][i%4]}"/><path d="M7 28Q2 5 19 5q18-1 15 23l-8 4H12z" fill="${hair}"/><path d="M9 17q5 0 9-7 4 7 13 7v5q0 10-11 10T9 22z" fill="#ffdab2"/><g stroke="#30281f" fill="none" stroke-width="1.6" stroke-linecap="round"><path d="M15 20v1m10-1v1m-7 5q2 2 4 0"/>${i%3===1?'<circle cx="14" cy="21" r="4"/><circle cx="26" cy="21" r="4"/><path d="M18 21h4"/>':''}</g></svg>`
}

// One ornament per budget: a house for the venue, a die for games, a bauble for everything else.
function ornament(cat,gift=false){
 const line='stroke="#143e32" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"'
 if(gift)return `<svg viewBox="0 0 64 64" aria-hidden="true"><g ${line}><path fill="${['#e2604c','#f2b63f','#8a81bd'][cat]}" d="M9 28h46v29H9z"/><path fill="${['#f07f6b','#ffcf66','#a69ed6'][cat]}" d="M5 19h54v11H5z"/><path fill="#fff6df" d="M27 19h10v38H27z"/><path fill="#fff6df" d="M32 19C20 19 14 6 22 5s10 14 10 14 2-13 10-14 2 14-10 14z"/></g></svg>`
 const body=[
  '<path fill="#fff3d6" d="M14 32h36v25H14z"/><path fill="#e2604c" d="M8 34 32 14l24 20z"/><path fill="#f2b63f" d="M27 43h10v14H27z"/><path d="M19 40h3m20 0h3" />',
  '<path fill="#ffd65c" d="M13 20h38v37H13z"/><g fill="#143e32" stroke="none"><circle cx="22" cy="29" r="3.6"/><circle cx="42" cy="29" r="3.6"/><circle cx="32" cy="38.500" r="3.6"/><circle cx="22" cy="48" r="3.6"/><circle cx="42" cy="48" r="3.6"/></g>',
  '<circle fill="#a69ed6" cx="32" cy="38" r="20"/><path fill="none" d="M13 34q9 7 19 0t19 0M15 45q8 6 17 0t17 0"/><circle fill="#fff" stroke="none" cx="25" cy="27" r="3.500"/>'
 ][cat]
 return `<svg viewBox="0 0 64 64" aria-hidden="true"><g ${line}><path fill="none" d="M32 2v10"/>${body}<path fill="#f2b63f" d="M28 9h8v7h-8z"/></g></svg>`
}
const firTree=`<svg class="fir" viewBox="0 0 600 660" aria-hidden="true"><ellipse cx="300" cy="606" rx="292" ry="50" fill="#fff"/><g fill="#fff" opacity=".9"><circle cx="58" cy="118" r="5"/><circle cx="118" cy="252" r="4"/><circle cx="42" cy="372" r="6"/><circle cx="154" cy="70" r="4"/><circle cx="462" cy="92" r="5"/><circle cx="538" cy="196" r="6"/><circle cx="494" cy="300" r="4"/><circle cx="568" cy="410" r="5"/></g>
<g stroke="#143e32" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"><path fill="#a5673f" d="M272 540h56v60q-28 9-56 0z"/>
<path fill="#17714f" d="M300 270 556 548q-42 24-86 2-42 24-85 2-42 22-85 0-43 22-85 0-43 22-85-2-44 22-86-2z"/>
<path fill="#1f8a61" d="M300 140 492 388q-32 20-64 2-32 20-64 2-32 18-64 0-32 18-64 0-32 18-64-2-32 18-64-2z"/>
<path fill="#2ba274" d="M300 44 430 234q-26 16-52 1-26 16-52 1-26 14-52 0-26 15-52-1-26 15-52-1z"/>
<path fill="#ffd65c" d="m300 6 12 25 27 4-20 19 5 27-24-13-24 13 5-27-20-19 27-4z"/></g>
<g fill="none" stroke="#ffe39a" stroke-width="5" stroke-linecap="round" opacity=".75"><path d="M232 168q66 40 140-12M186 322q110 56 232-16M126 470q170 74 354-18"/></g></svg>`
