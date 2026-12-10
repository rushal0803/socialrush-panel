// Node-only transport for disposable localhost fixture; never accepts a connection URL or arbitrary SQL.
import {spawn} from "node:child_process";
import {secureFixtureEnabled} from "./secure-fixture-auth.mjs";
const queries=Object.freeze({
 recover_one_unified_generation:"select to_jsonb(socialrush_ai.recover_one_unified_generation());",
 reserve_unified_generation:"select socialrush_ai.reserve_unified_generation(:'a'::uuid,:'b',:'c',:'d');",
 finish_unified_generation:"select to_jsonb(socialrush_ai.finish_unified_generation(:'a'::uuid,:'b',:'c',:'d'));",
 read_unified_generation:"select socialrush_ai.read_unified_generation(:'a'::uuid,:'b');",
 unified_studio_snapshot:"select socialrush_ai.unified_studio_snapshot(:'a'::uuid);",
 read_unified_subscription:"select socialrush_ai.read_unified_subscription(:'a'::uuid);",
 apply_unified_subscription:"select socialrush_ai.apply_unified_subscription(:'a'::uuid,:'b'::jsonb,:'c'::integer);",
 read_unified_growth:"select socialrush_ai.read_unified_growth(:'a'::uuid);",
 save_unified_growth:"select socialrush_ai.save_unified_growth(:'a'::uuid,:'b',:'c'::jsonb,:'d'::jsonb);",
 task_unified_growth:"select socialrush_ai.task_unified_growth(:'a'::uuid,:'b',:'c'::integer,:'d'::boolean,:'e'::integer);",
 read_unified_agency:"select socialrush_ai.read_unified_agency(:'a',:'b'::uuid);",
 apply_unified_agency:"select socialrush_ai.apply_unified_agency(:'a',:'b'::uuid,:'c'::jsonb,:'d'::integer);",
 read_mock_fixture_identity:"select socialrush_ai.read_mock_fixture_identity(:'a'::uuid);",
 read_mock_revenue:"select socialrush_ai.read_mock_revenue(:'a'::uuid);",
 save_mock_revenue_scenario:"select socialrush_ai.save_mock_revenue_scenario(:'a'::uuid,:'b',:'c',:'d'::integer,:'e'::integer,:'f'::integer,:'g'::integer);",
 read_mock_agency:"select socialrush_ai.read_mock_agency(:'a',:'b'::uuid);",
 apply_mock_agency:"select socialrush_ai.apply_mock_agency(:'a',:'b'::uuid,:'c'::jsonb,:'d'::integer);",
 read_mock_subscription:"select socialrush_ai.read_mock_subscription(:'a'::uuid);",
 apply_mock_subscription:"select socialrush_ai.apply_mock_subscription(:'a'::uuid,:'b'::jsonb,:'c'::integer);",
 read_growth_workspace:"select socialrush_ai.read_growth_workspace(:'a'::uuid);",
 save_growth_plan:"select socialrush_ai.save_growth_plan(:'a'::uuid,:'b',:'c'::jsonb,:'d'::jsonb);",
 set_growth_task:"select socialrush_ai.set_growth_task(:'a'::uuid,:'b',:'c'::integer,:'d'::boolean,:'e'::integer);",
 record_mock_attempt:"select to_jsonb(socialrush_ai.record_mock_attempt(:'a'::uuid));",
 reserve_mock_generation:"select socialrush_ai.reserve_mock_generation(:'a'::uuid,:'b',:'c',:'d');",
 finalize_mock_result:"select to_jsonb(socialrush_ai.finalize_mock_result(:'a'::uuid,:'b',:'c'));",
 finish_mock_generation:"select to_jsonb(socialrush_ai.finish_mock_generation(:'a'::uuid,:'b',:'c'));",
 read_mock_generation:"select socialrush_ai.read_mock_generation(:'a'::uuid,:'b');",
 list_mock_history:"select socialrush_ai.list_mock_history(:'a'::uuid,:'b'::integer);",
 studio_snapshot:"select jsonb_build_object('balance',coalesce((select balance from socialrush_ai.credit_accounts where user_id=:'a'::uuid),0),'history',socialrush_ai.list_mock_history(:'a'::uuid,20));"
});
export async function secureFixtureCall(name,values){
 if(!secureFixtureEnabled())throw Error("FIXTURE_DISABLED");
 if(!Object.hasOwn(queries,name)||!Array.isArray(values)||values.length>7||values.some(v=>typeof v!=="string"&&typeof v!=="number"&&typeof v!=="boolean"))throw Error("INVALID_FIXTURE_CALL");
 return new Promise((resolve,reject)=>{
  const args=["-X","-qAt","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p","5432","-U","postgres","-d","ai_credit_fixture"];
  values.forEach((v,i)=>args.push("-v",String.fromCharCode(97+i)+"="+String(v)));
  const child=spawn("psql",args,{env:{PATH:process.env.PATH,PGPASSWORD:process.env.PGPASSWORD,PGCONNECT_TIMEOUT:"3",PGOPTIONS:"-c statement_timeout=5000"},stdio:["pipe","pipe","pipe"],timeout:8000});
  let out="",err="";
  child.stdout.on("data",x=>{out+=x;if(out.length>1000000)child.kill();});
  child.stderr.on("data",x=>{if(err.length<8000)err+=x;});
  child.on("error",()=>reject(Error("FIXTURE_SQL_ERROR")));
  child.on("close",code=>{
   if(code!==0)return reject(Error(err.match(/ERROR:\s+([A-Z_]+)/)?.[1]??"FIXTURE_SQL_ERROR"));
   try{resolve(out.trim()?JSON.parse(out.trim()):null);}catch{reject(Error("FIXTURE_SQL_ERROR"));}
  });
  child.stdin.on("error",()=>reject(Error("FIXTURE_SQL_ERROR")));
  child.stdin.end("set role service_role;\n"+queries[name]+"\n");
 });
}
