// Bounded local scheduler. No HTTP route, hosted cron or production connection.
import {setTimeout as sleep} from "node:timers/promises";
import {secureFixtureEnabled} from "./secure-fixture-auth.mjs";
import {secureFixtureCall} from "./secure-fixture-transport.mjs";
export function recoveryFixtureEnabled(env=process.env){
 return secureFixtureEnabled(env)&&env.SOCIALRUSH_UNIFIED_FIXTURE==="1"&&env.SOCIALRUSH_RECOVERY_FIXTURE==="1";
}
export async function runFixtureRecoverySchedule({env=process.env,call=secureFixtureCall,ticks=3,intervalMs=250,batchSize=10,signal,wait=sleep}={}){
 if(!recoveryFixtureEnabled(env))throw Error("RECOVERY_FIXTURE_DISABLED");
 if(!Number.isInteger(ticks)||ticks<1||ticks>10||!Number.isInteger(intervalMs)||intervalMs<10||intervalMs>60000||!Number.isInteger(batchSize)||batchSize<1||batchSize>20)throw Error("INVALID_RECOVERY_CONFIG");
 const stats={mock:true,ticks:0,attempts:0,refunded:0,empty:0,failures:0};
 for(let tick=0;tick<ticks&&!signal?.aborted;tick++){
  if(!recoveryFixtureEnabled(env))throw Error("RECOVERY_FIXTURE_DISABLED");
  stats.ticks++;
  for(let i=0;i<batchSize&&!signal?.aborted;i++){
   if(!recoveryFixtureEnabled(env))throw Error("RECOVERY_FIXTURE_DISABLED");
   stats.attempts++;
   try{
    const result=await call("recover_one_unified_generation",[]);
    if(result==="none"){stats.empty++;break;}
    if(result==="refunded"){stats.refunded++;continue;}
    // A concurrent terminal/no-op response is not counted as a new refund.
    if(result==="completed"||result==="reserved")break;
    throw Error("INVALID_RECOVERY_RESULT");
   }catch{stats.failures++;break;}
  }
  if(tick+1<ticks&&!signal?.aborted){
   try{await wait(intervalMs,undefined,{signal});}catch(e){if(!signal?.aborted)throw e;}
  }
 }
 return stats;
}
