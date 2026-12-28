// Actual Docker runtime verification with invented documents only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {buildCanaraExtractionArgs,prepareCanaraOfflinePdfReview} from '../../lib/admin/canara-isolated-extraction.mjs';
import {createCanaraRedactedReport,readCanaraRedactedReport} from '../../lib/admin/canara-redacted-review-report.mjs';
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.SOCIALRUSH_CANARA_DOCKER_QA,'1');
const image=process.env.SOCIALRUSH_CANARA_TEST_IMAGE;
assert.match(image||'',/^sha256:[0-9a-f]{64}$/);
const docker=(args)=> {
 const r=spawnSync('/usr/bin/docker',['--host=unix:///var/run/docker.sock',...args],{encoding:'utf8',timeout:25000,maxBuffer:2097152,env:{PATH:'/usr/bin:/bin',HOME:'/nonexistent',DOCKER_CONFIG:'/nonexistent'}});
 assert.equal(r.status,0,'Docker test command failed');
 return r.stdout.trim();
};
const account={accountNumber:'00000000000000',ifsc:'CNRB0ZZZZZZ'};
const reference='012345678901';
const head='Date'.padEnd(20)+'Particulars'.padEnd(25)+'Deposits'.padEnd(15)+'Withdrawals'.padEnd(15)+'Balance';
const line=(d,a,b)=>d.padEnd(53-a.length)+a.padEnd(82-(53-a.length)-b.length)+b;
function fixturePdf(pages){
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>'];
 const kids=[];
 for(const lines of pages){
  const page=objs.length+1,streamId=page+1;
  kids.push(page+' 0 R');
  const esc=s=>s.replace(/[\\()]/g,c=>'\\'+c);
  const stream='BT /F1 9 Tf 14 TL 36 750 Td\n'+lines.map((l,i)=>(i?'T* ':'')+'('+esc(l)+') Tj').join('\n')+'\nET\n';
  objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+streamId+' 0 R >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream');
 }
 objs[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count '+kids.length+' >>';
 let pdf='%PDF-1.4\n',offsets=[0];
 for(let i=0;i<objs.length;i++){offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n';}
 const start=Buffer.byteLength(pdf);
 pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
 return Buffer.from(pdf,'ascii');
}
const pages=[
 ['Statement for A/c '+account.accountNumber+' for the period 01-Jan-2030 to 02-Jan-2030','IFSC Code '+account.ifsc,head,'Opening Balance 100.00','             UPI/CR/'+reference+'/INVENTED/01/01/2030 10:00:00',line('01-01-2030','500.00','600.00'),'             Chq: '+reference,'Closing Balance 600.00','page 1'],
 ['COMPUTER OUTPUT- DOES NOT REQUIRE SIGNATURE','----- END OF STATEMENT -----','page 2']
];
// Inspect the test image: inherited volumes would violate the no-mount contract.
const cfg=JSON.parse(docker(['image','inspect',image]))[0].Config;
assert.ok(!cfg.Volumes||Object.keys(cfg.Volumes).length===0);
const before=docker(['ps','-aq','--filter','name=canara-review-']);
// Probe the same runtime restrictions in a separate dummy container.
const probe=buildCanaraExtractionArgs(image,'canara-review-'+randomUUID());
const index=probe.indexOf('--entrypoint=/usr/bin/pdftotext');
assert.ok(index>=0);
probe.splice(index,probe.length-index,'--entrypoint=/bin/sh',image,'-c',
 'set -eu; test "$(id -u)" = 65534; grep -Eq "^CapEff:[[:space:]]+0+$" /proc/self/status; grep -Eq "^NoNewPrivs:[[:space:]]+1$" /proc/self/status; test "$(ls /sys/class/net)" = lo; awk \'$2=="/" && $4 ~ /(^|,)ro(,|$)/ {found=1} END{exit !found}\' /proc/mounts; echo ISOLATION_PASS');
assert.equal(docker(probe),'ISOLATION_PASS');
const pdf=fixturePdf(pages);
try{
 const review=await prepareCanaraOfflinePdfReview({pdf,expectedAccount:account,image,enabled:true});
 assert.equal(review.ok,true,review.reason);
 assert.equal(review.sourceAuthenticated,false);assert.equal(review.settlementAllowed,false);
 assert.equal(review.candidates.length,1);assert.equal(review.candidates[0].reference,reference);
 assert.equal(review.candidates[0].amountPaise,50000);
 const redacted=createCanaraRedactedReport(review);
 assert.equal(redacted.ok,true);assert.equal(redacted.report.candidates[0].referenceSuffix,'8901');
 assert.ok(readCanaraRedactedReport(JSON.stringify(redacted.report)).ok);
 const wrong=await prepareCanaraOfflinePdfReview({pdf,expectedAccount:{...account,ifsc:'CNRB0YYYYYY'},image,enabled:true});
 assert.equal(wrong.ok,false);
 const bad=await prepareCanaraOfflinePdfReview({pdf:Buffer.from('%PDF-1.4\nINVALID'),expectedAccount:account,image,enabled:true});
 assert.equal(bad.ok,false);
}finally{
 pdf.fill(0);
 assert.equal(docker(['ps','-aq','--filter','name=canara-review-']),before,'No leftover review containers expected');
}
console.log('PASS: dummy PDF actual Docker extraction, runtime isolation probe, unverified redacted report, mismatch/malformed denial and container cleanup');
