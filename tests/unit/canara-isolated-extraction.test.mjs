import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCanaraExtractionArgs,prepareCanaraOfflinePdfReview} from '../../lib/admin/canara-isolated-extraction.mjs';
const image='sha256:'+'a'.repeat(64),name='canara-review-11111111-1111-4111-8111-111111111111';
test('isolated PDF command is fixed, local-image only, no mounts or network',()=>{
 const args=buildCanaraExtractionArgs(image,name);
 for(const flag of ['--pull=never','--network=none','--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--user=65534:65534','--memory=192m','--pids-limit=32','--log-driver=none','--interactive','--entrypoint=/usr/bin/pdftotext'])assert.ok(args.includes(flag),flag);
 assert.deepEqual(args.slice(-6),[image,'-layout','-enc','UTF-8','-','-']);
 assert.ok(!args.some(x=>/^(--mount|--volume|--privileged|--env|--publish)/.test(x)));
 for(const bad of ['latest','registry.invalid/image:latest','--privileged','sha256:bad'])assert.throws(()=>buildCanaraExtractionArgs(bad,name));
 assert.throws(()=>buildCanaraExtractionArgs(image,'--privileged'));
});
test('offline extraction stays disabled without explicit opt-in, rejects invalid input before spawning',async()=>{
 assert.equal((await prepareCanaraOfflinePdfReview()).reason,'OFFLINE_REVIEW_DISABLED');
 if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.NODE_ENV==='production')return;
 assert.equal((await prepareCanaraOfflinePdfReview({enabled:true,pdf:Buffer.from('invalid pdf')})).reason,'INVALID_PDF');
 assert.equal((await prepareCanaraOfflinePdfReview({enabled:true,pdf:Buffer.from('%PDF-1.4'),image:'latest'})).reason,'AUDITED_LOCAL_IMAGE_REQUIRED');
 assert.equal((await prepareCanaraOfflinePdfReview({enabled:true,pdf:Buffer.from('%PDF-1.4'),image})).reason,'ACCOUNT_CONFIGURATION_REQUIRED');
 assert.equal((await prepareCanaraOfflinePdfReview({enabled:true,pdf:Buffer.alloc(8*1024*1024+1),image})).reason,'INVALID_PDF');
});
