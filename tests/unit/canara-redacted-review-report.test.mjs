import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCanaraRedactedReport,readCanaraRedactedReport} from '../../lib/admin/canara-redacted-review-report.mjs';
const candidate={reference:'012345678901',method:'manual_upi',currency:'INR',amountPaise:50000,observedAtMs:Date.parse('2030-01-01T04:30:00Z'),evidenceStatus:'unverified_statement_claim'};
const review={ok:true,reviewOnly:true,sourceAuthenticated:false,settlementAllowed:false,rowsExamined:3,ambiguousRows:1,excludedRows:1,candidates:[candidate]};
test('report projection masks reference and strips settlement fields',()=>{
 const r=createCanaraRedactedReport(review);
 assert.equal(r.ok,true);
 assert.deepEqual(r.report.candidates,[{referenceSuffix:'8901',method:'manual_upi',amountPaise:50000,observedAtMs:candidate.observedAtMs}]);
 assert.equal(r.report.settlementAllowed,false);
 const json=JSON.stringify(r.report);
 assert.ok(!json.includes(candidate.reference));
 assert.deepEqual(readCanaraRedactedReport(json),r);
});
test('rejects malformed, unredacted, forged approval and inconsistent counts',()=>{
 const r=createCanaraRedactedReport(review).report;
 for(const bad of [{...r,settlementAllowed:true},{...r,sourceAuthenticated:true},{...r,rowsExamined:4},{...r,accountNumber:'00000000000000'},{...r,candidates:[{...r.candidates[0],reference:candidate.reference}]},{...r,candidates:[{...r.candidates[0],referenceSuffix:'<x>'}]},{...r,candidates:[{...r.candidates[0],amountPaise:0}]}])assert.equal(readCanaraRedactedReport(JSON.stringify(bad)).ok,false);
 assert.equal(readCanaraRedactedReport('x'.repeat(2097153)).ok,false);
 assert.equal(createCanaraRedactedReport({...review,sourceAuthenticated:true}).ok,false);
 assert.equal(createCanaraRedactedReport({...review,rowsExamined:4,candidates:[candidate,candidate]}).ok,false);
});
test('local viewer has no upload, persistence or payment action and explicit hosted gate',()=>{
 const ui=readFileSync('components/admin/CanaraRedactedReview.tsx','utf8'),page=readFileSync('app/admin/payments/page.tsx','utf8');
 assert.doesNotMatch(ui,/\bfetch\s*\(|localStorage|sessionStorage|\.rpc\s*\(|XMLHttpRequest/);
 assert.match(ui,/Unverified statement claims/);
 assert.match(page,/!process.env.VERCEL && !process.env.VERCEL_ENV && process.env.NODE_ENV === "development" && process.env.SOCIALRUSH_CANARA_REDACTED_REVIEW === "1"/);
});
