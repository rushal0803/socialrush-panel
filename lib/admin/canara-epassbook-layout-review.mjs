// Canara layout review candidate; not a PDF decoder or an authenticated bank feed.
// Accept only synthetic fixture document markers and synthetic references.
// No file I/O, live API, account configuration or financial mutations.
const fail=reason=>({ok:false,reason});
const fixtureRef=s=>typeof s==='string'&&/^000000[0-9]{6}$/.test(s);
const header=/^\s*Date\s+Particulars\s+Deposits\s+Withdrawals\s+Balance\s*$/;
const datePattern=/^\s*(\d{2}-\d{2}-\d{4})\s+/;
const monetary=/(?<![\d,.\w])(?:0|[1-9]\d{0,9}|[1-9]\d{0,2}(?:,\d{3}){1,3})\.\d{2}(?![\d,.\w])/g;
function paise(s){
 if(!/^(?:0|[1-9]\d{0,9}|[1-9]\d{0,2}(?:,\d{3}){1,3})\.\d{2}$/.test(s))return null;
 const [a,b]=s.replaceAll(',','').split('.');
 const n=Number(a)*100+Number(b);
 return Number.isSafeInteger(n)&&n<=999999999999?n:null;
}
function utcFromIst(date,time){
 if(!/^\d{2}-\d{2}-\d{4}$/.test(date)||!/^\d{2}:\d{2}:\d{2}$/.test(time))return null;
 const [d,m,y]=date.split('-').map(Number),[h,min,s]=time.split(':').map(Number);
 if(y<2000||y>2099||h>23||min>59||s>59)return null;
 const t=Date.UTC(y,m-1,d,h,min,s),dt=new Date(t);
 if(dt.getUTCDate()!==d||dt.getUTCMonth()!==m-1)return null;
 return t-19800000;
}
function moneyMatches(line){return [...line.matchAll(monetary)];}
function classifyRow(lines,previous,cols){
 const dated=lines.filter(l=>datePattern.test(l));
 const refs=lines.filter(l=>/^\s*Chq:/.test(l));
 if(dated.length!==1||refs.length!==1||lines.length>35)return null;
 const line=dated[0],date=line.match(datePattern)[1],m=moneyMatches(line);
 if(m.length!==2)return null;
 const amount=paise(m[0][0]),balance=paise(m[1][0]);
 if(amount===null||amount<=0||balance===null)return null;
 // Right-aligned columns may shift between pages; compare to that page's header ends.
 const amountEnd=m[0].index+m[0][0].length,balanceEnd=m[1].index+m[1][0].length;
 const dep=Math.abs(amountEnd-cols.deposit),withdraw=Math.abs(amountEnd-cols.withdraw);
 if(Math.abs(balanceEnd-cols.balance)>7||Math.min(dep,withdraw)>7||dep===withdraw)return null;
 const direction=dep<withdraw?'credit':'debit';
 if(previous+(direction==='credit'?amount:-amount)!==balance)return null;
 const narration=lines.filter(l=>!/^\s*Chq:/.test(l)).map(l=>{
   if(l===line)return l.slice(datePattern.exec(l)[0].length,m[0].index).trim();
   return l.trim();
 }).join('').replace(/\s+/g,'');
 const chq=refs[0].trim().slice(4).trim();
 const upi=narration.match(/^UPI\/(CR|DR)\/(\d{12})\//);
 const imps=narration.match(/^MOB-IMPS-(CR|DR)\//);
 const reversal=narration.match(/^UPI\/(\d{12})\//);
 if(!fixtureRef(chq)&&chq!=='')return null;
 if(upi&&!fixtureRef(upi[2])||reversal&&!fixtureRef(reversal[1]))return null;
 const reference=upi?.[2]??reversal?.[1]??(chq||null);
 const ts=narration.match(/\/(\d{2})\/(\d{2})\/(\d{4})(\d{2}:\d{2}:\d{2})(?:\/\d{12})?$/);
 const settledAtMs=ts&&ts[1]+'-'+ts[2]+'-'+ts[3]===date?utcFromIst(date,ts[4]):null;
 let candidate=false,method=null;
 if(upi){
  method='manual_upi';
  candidate=upi[1]==='CR'&&direction==='credit'&&upi[2]===chq;
 }else if(imps){
  method='manual_bank_transfer';
  candidate=imps[1]==='CR'&&direction==='credit'&&fixtureRef(chq)&&narration.endsWith('/'+chq);
 }
 // Unknown/reversal rows remain visible to the conflict detector, never eligible.
 return {reference,amount,balance,direction,method,settledAtMs,candidate:!!(candidate&&settledAtMs!==null)};
}
export function reviewCanaraSyntheticLayout(layout){
 if(typeof layout!=='string'||Buffer.byteLength(layout,'utf8')>2097152||layout.includes('\0'))return fail('INVALID_LAYOUT');
 const pages=layout.replace(/\r\n/g,'\n').split('\f').filter(p=>p.trim());
 if(!pages.length||pages.length>100||!pages[0].includes('SYNTHETIC CANARA FIXTURE')||!pages[0].includes('A/c XXXXXXXXX0000'))return fail('SYNTHETIC_FIXTURE_REQUIRED');
 let balance=null,closed=false;const rows=[];
 for(const page of pages){
  const lines=page.split('\n'),i=lines.findIndex(l=>header.test(l));
  if(i<0){if(closed&&/^\s*(?:-+\s*)?END OF SYNTHETIC STATEMENT(?:\s*-+)?\s*$/m.test(page)&&!lines.some(l=>datePattern.test(l)))continue;return fail('MISSING_HEADER');}
  if(closed)return fail('DATA_AFTER_CLOSE');
  const h=lines[i],cols={deposit:h.indexOf('Deposits')+8,withdraw:h.indexOf('Withdrawals')+11,balance:h.indexOf('Balance')+7};
  let group=[];
  for(const l of lines.slice(i+1)){
   if(!l.trim()||/^\s*page \d+\s*$/.test(l))continue;
   if(/Opening Balance/.test(l)){
    const m=moneyMatches(l);
    if(balance!==null||group.length||m.length!==1||(balance=paise(m[0][0]))===null)return fail('INVALID_OPENING');
    continue;
   }
   if(/Closing Balance/.test(l)){
    const m=moneyMatches(l);
    if(group.length||m.length!==1||balance===null||paise(m[0][0])!==balance)return fail('INVALID_CLOSING');
    closed=true;break;
   }
   if(balance===null)return fail('MISSING_OPENING');
   group.push(l);
   if(/^\s*Chq:/.test(l)){
    const row=classifyRow(group,balance,cols);
    if(!row)return fail('INVALID_ROW_OR_BALANCE');
    balance=row.balance;rows.push(row);group=[];
    if(rows.length>10000)return fail('ROW_LIMIT');
   }
  }
  if(group.length)return fail('INCOMPLETE_ROW');
 }
 if(!closed||!rows.length)return fail('MISSING_CLOSING_OR_ROWS');
 const occurrences=new Map();
 for(const r of rows)if(r.reference)occurrences.set(r.reference,(occurrences.get(r.reference)||0)+1);
 const candidates=[];
 let ambiguous=0,excluded=0;
 for(const r of rows){
  if(r.reference&&occurrences.get(r.reference)>1){ambiguous++;continue;}
  if(!r.candidate){excluded++;continue;}
  candidates.push({sourceId:'fixture-canara-'+r.reference,receivingAccountId:'fixture-canara-account',reference:'FIXTURE-'+r.reference,method:r.method,currency:'INR',amountPaise:r.amount,direction:'credit',status:'settled',settledAtMs:r.settledAtMs});
 }
 return {ok:true,reviewOnly:true,rowsExamined:rows.length,ambiguousRows:ambiguous,excludedRows:excluded,candidates};
}
