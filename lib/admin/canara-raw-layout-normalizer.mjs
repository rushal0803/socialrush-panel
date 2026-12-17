// Strict adapter for the observed Canara e-passbook page envelope.
// Printed account metadata is NOT proof of bank provenance. No storage,
// network access, settlement, logging or raw PDF processing in this module.
import {prepareCanaraStatementReview} from './canara-epassbook-layout-review.mjs';
const fail=reason=>({ok:false,reason});
const header=/^\s*Date\s+Particulars\s+Deposits\s+Withdrawals\s+Balance\s*$/;
const dateRow=/^\s*(\d{2})-(\d{2})-(\d{4})\s+/;
const statement=/^Statement for A\/c\s+(\d{10,18})\s+for the period\s+(\d{2}-[A-Za-z]{3}-\d{4})\s+to\s+(\d{2}-[A-Za-z]{3}-\d{4})$/;
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function day(y,m,d){
 if(y<2000||y>2099||m<1||m>12||d<1||d>31)return null;
 const n=Date.UTC(y,m-1,d),v=new Date(n);
 return v.getUTCDate()===d&&v.getUTCMonth()===m-1?n:null;
}
function periodDate(value){
 const [d,m,y]=value.split('-');
 return day(Number(y),months.indexOf(m)+1,Number(d));
}
export function reviewCanaraExtractedLayout(raw,expectedAccount){
 if(typeof raw!=='string'||Buffer.byteLength(raw,'utf8')>2097152||/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(raw))return fail('INVALID_RAW_LAYOUT');
 if(typeof expectedAccount?.accountNumber!=='string'||!/^\d{10,18}$/.test(expectedAccount.accountNumber)||
    typeof expectedAccount?.ifsc!=='string'||!/^CNRB0[A-Z0-9]{6}$/.test(expectedAccount.ifsc))return fail('ACCOUNT_CONFIGURATION_REQUIRED');
 const pages=raw.replace(/\r\n/g,'\n').split('\f');
 if(!pages.at(-1)?.trim())pages.pop();
 if(pages.length<2||pages.length>100||pages.some(p=>!p.trim()))return fail('INVALID_PAGE_SEQUENCE');
 const normalized=[];
 let start,end,closingCount=0;
 for(let i=0;i<pages.length;i++){
  const lines=pages[i].split('\n');
  while(lines.length&&!lines.at(-1).trim())lines.pop();
  const footer=lines.pop()?.trim();
  if(footer!=='page '+(i+1)||lines.some(l=>/^\s*page\s+\d+\s*$/i.test(l)))return fail('INVALID_PAGE_NUMBER');
  const nonempty=lines.filter(l=>l.trim());
  if(i===pages.length-1){
   if(closingCount!==1||nonempty.length!==2||
      nonempty[0].trim()!=='COMPUTER OUTPUT- DOES NOT REQUIRE SIGNATURE'||
      !/^-+\s*END OF STATEMENT\s*-+$/.test(nonempty[1].trim()))return fail('INVALID_DISCLAIMER_PAGE');
   normalized.push('END OF NORMALIZED STATEMENT');
   continue;
  }
  const headers=lines.map((l,j)=>header.test(l)?j:-1).filter(j=>j>=0);
  if(headers.length!==1)return fail('INVALID_TABLE_HEADER');
  const h=headers[0],meta=lines.slice(0,h).filter(l=>l.trim()).map(l=>l.trim());
  if(i===0){
   const s=meta[0]?.match(statement);
   const accountLines=meta.filter(l=>/\bA\/c\b/i.test(l));
   const codes=meta.filter(l=>/\bIFSC\b/i.test(l));
   const code=codes[0]?.match(/\bIFSC Code\s*:?\s*(CNRB0[A-Z0-9]{6})$/);
   if(!s||accountLines.length!==1||codes.length!==1||!code||s[1]!==expectedAccount.accountNumber||code[1]!==expectedAccount.ifsc)return fail('ACCOUNT_METADATA_MISMATCH');
   start=periodDate(s[2]);end=periodDate(s[3]);
   if(start===null||end===null||end<start)return fail('INVALID_STATEMENT_PERIOD');
   if(meta.some(l=>dateRow.test(l)||/^Chq:/.test(l)||/Opening Balance|Closing Balance|SYNTHETIC CANARA FIXTURE/.test(l)))return fail('UNEXPECTED_PRE_HEADER_DATA');
  }else if(meta.length)return fail('UNEXPECTED_CONTINUATION_METADATA');
  const body=lines.slice(h+1);
  for(const l of body){
   if(/^\s*Closing Balance\s/.test(l)){
    closingCount++;
    if(i!==pages.length-2||closingCount!==1)return fail('INVALID_CLOSING_PAGE');
   }
   const d=l.match(dateRow);
   if(d){
    const n=day(Number(d[3]),Number(d[2]),Number(d[1]));
    if(n===null||n<start||n>end)return fail('ROW_OUTSIDE_STATEMENT_PERIOD');
   }
  }
  // Preserve every transaction/table line and exact column spacing. Only
  // validated envelope metadata and numbered footer are removed.
  normalized.push([...(i===0?['A/c '+expectedAccount.accountNumber,'IFSC '+expectedAccount.ifsc]:[]),lines[h],...body].join('\n'));
 }
 return prepareCanaraStatementReview(normalized.join('\f'),expectedAccount);
}
