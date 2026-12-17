import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,existsSync,rmSync,chmodSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const script='scripts/canara-offline-review.mjs';
const run=(dir,flag,extra={})=>spawnSync(process.execPath,[script,dir],{encoding:'utf8',timeout:5000,env:{PATH:process.env.PATH,...(flag?{SOCIALRUSH_CANARA_OFFLINE_REVIEW:'1'}:{}),...extra}});
test('operator CLI refuses absent opt-in and CI execution without leaking path',()=>{
 const path='/private/never-log-this';
 for(const r of [run(path,false),run(path,true,{GITHUB_ACTIONS:'true'}),run(path,true,{VERCEL:'1'})]){
  assert.equal(r.status,1);assert.doesNotMatch(r.stderr,/never-log-this/);assert.equal(r.stdout,'');
 }
});
test('operator CLI refuses unsafe private files and existing report without processing any PDF',()=>{
 if(process.platform!=='linux')return;
 const dir=mkdtempSync(join(tmpdir(),'canara-cli-test-'));
 try{
  const config=join(dir,'review-config.json'),output=join(dir,'review-redacted.json');
  chmodSync(dir,0o700);
  writeFileSync(config,'{"invalid":"never-log-this"}',{mode:0o600});
  const a=run(dir,true);assert.equal(a.status,1);assert.equal(a.stdout,'');assert.doesNotMatch(a.stderr,/never-log-this/);assert.equal(existsSync(output),false);
  writeFileSync(output,'existing',{mode:0o600});
  const b=run(dir,true);assert.equal(b.status,1);assert.equal(existsSync(output),true);
  rmSync(output);rmSync(config);symlinkSync('/dev/null',config);
  const c=run(dir,true);assert.equal(c.status,1);assert.equal(existsSync(output),false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
