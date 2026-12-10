// Explicitly invoked only by local fixture CI. Defaults to three bounded ticks.
import {runFixtureRecoverySchedule} from "../lib/ai/fixture-recovery-scheduler.mjs";
const controller=new AbortController();
process.once("SIGINT",()=>controller.abort());
process.once("SIGTERM",()=>controller.abort());
try{
 const stats=await runFixtureRecoverySchedule({signal:controller.signal});
 console.log(JSON.stringify(stats));
 if(stats.failures||controller.signal.aborted)process.exitCode=1;
}catch(e){
 console.error(e?.message==="RECOVERY_FIXTURE_DISABLED"?"RECOVERY_FIXTURE_DISABLED":"RECOVERY_FIXTURE_FAILED");
 process.exitCode=1;
}
