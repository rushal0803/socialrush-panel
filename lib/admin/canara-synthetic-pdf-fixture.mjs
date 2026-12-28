function fixturePdf(lines){
 const escape=s=>s.replace(/[\\()]/g,c=>'\\'+c);
 const stream='BT /F1 10 Tf 12 TL 36 750 Td\n'+lines.map((l,i)=>(i?'T* ':'')+'('+escape(l)+') Tj').join('\n')+'\nET\n';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'];
 let pdf='%PDF-1.4\n',offsets=[0];
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const start=Buffer.byteLength(pdf);
 pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
 return Buffer.from(pdf,'ascii');
}
const header='Date'.padEnd(20)+'Particulars'.padEnd(25)+'Deposits'.padEnd(15)+'Withdrawals'.padEnd(15)+'Balance';
const line=(d,c,w,b)=>{let s=d;for(const [v,end] of [[c,53],[w,71],[b,82]])if(v)s=s.padEnd(end-v.length)+v;return s;};
const entry=(desc,c,w,b,chq)=>['             '+desc,line('01-01-2030',c,w,b),'             Chq: '+chq];
const makeLines=(rows,close='600.00')=>['SYNTHETIC CANARA FIXTURE','Statement for A/c XXXXXXXXX0000',header,'Opening Balance'.padEnd(76)+'100.00',...rows,'Closing Balance'.padEnd(82-close.length)+close];
const incoming=entry('UPI/CR/000000000001/FIXTURE/UPI//FAKE/01/01/2030 10:00:00','500.00','','600.00','000000000001');

export function createCanaraSyntheticPdf(){return fixturePdf(makeLines(incoming));}
