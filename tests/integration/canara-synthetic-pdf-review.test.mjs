import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createCanaraSyntheticPdf} from '../../lib/admin/canara-synthetic-pdf-fixture.mjs';
import {reviewCanaraSyntheticLayout} from '../../lib/admin/canara-epassbook-layout-review.mjs';

// Generate only known synthetic PDF bytes in memory. This test does not accept
// a filename, external PDF, password, or user-provided data.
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
function extract(pdf){
 const p=spawnSync('pdftotext',['-layout','-enc','UTF-8','-','-'],{input:pdf,encoding:'utf8',timeout:10000,maxBuffer:2097152,windowsHide:true});
 if(p.error||p.status!==0||p.signal)throw Error('SYNTHETIC_PDF_EXTRACTION_FAILED');
 assert.equal(typeof p.stdout,'string');
 return p.stdout;
}
test('actual synthetic PDF bytes -> layout extraction -> normalized review candidate',()=>{
 const layout=extract(fixturePdf(makeLines(incoming)));
 const r=reviewCanaraSyntheticLayout(layout);
 assert.equal(r.ok,true,r.reason);
 assert.equal(r.reviewOnly,true);
 assert.deepEqual(r.candidates.map(({reference,amountPaise,method,settledAtMs})=>({reference,amountPaise,method,settledAtMs})),[{reference:'FIXTURE-000000000001',amountPaise:50000,method:'manual_upi',settledAtMs:Date.parse('2030-01-01T04:30:00Z')}]);
});
test('PDF reversal and non-incoming transaction cannot become eligible receipt',()=>{
 const reversal=entry('UPI/000000000001/D01/01/01/2030','50.00','','650.00','');
 const debit=entry('UPI/DR/000000000002/FIXTURE/01/01/2030 10:01:00','','100.00','550.00','000000000002');
 const r=reviewCanaraSyntheticLayout(extract(fixturePdf(makeLines([...incoming,...reversal,...debit],'550.00'))));
 assert.equal(r.ok,true,r.reason);
 assert.equal(r.candidates.length,0);assert.equal(r.ambiguousRows,2);assert.equal(r.excludedRows,1);
});
test('PDF with missing fixture marker or inconsistent balance fails closed',()=>{
 const lines=makeLines(incoming);lines[0]='NOT A FIXTURE';
 assert.equal(reviewCanaraSyntheticLayout(extract(fixturePdf(lines))).ok,false);
 assert.equal(reviewCanaraSyntheticLayout(extract(fixturePdf(makeLines(incoming,'601.00')))).ok,false);
});

test('admin QA download uses exact binary fixture already verified by Poppler',()=>{
 const pdf=createCanaraSyntheticPdf();
 assert.deepEqual(pdf,fixturePdf(makeLines(incoming)));
 assert.equal(reviewCanaraSyntheticLayout(extract(pdf)).ok,true);
});
