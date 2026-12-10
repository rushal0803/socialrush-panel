// Local PostgreSQL fixture only. No hosted transport or browser credentials.
import { spawn } from "node:child_process";
import { createDurableAdapter } from "../../lib/ai/durable-mock-api.mjs";
const queries={
  read_mock_revenue:"select socialrush_ai.read_mock_revenue(:'a'::uuid);",
  save_mock_revenue_scenario:"select socialrush_ai.save_mock_revenue_scenario(:'a'::uuid,:'b',:'c',:'d'::integer,:'e'::integer,:'f'::integer,:'g'::integer);",
  read_mock_agency:"select socialrush_ai.read_mock_agency(:'a',:'b'::uuid);",
  apply_mock_agency:"select socialrush_ai.apply_mock_agency(:'a',:'b'::uuid,:'c'::jsonb,:'d'::integer);",
  read_mock_subscription:"select socialrush_ai.read_mock_subscription(:'a'::uuid);",
  apply_mock_subscription:"select socialrush_ai.apply_mock_subscription(:'a'::uuid,:'b'::jsonb,:'c'::integer);",
  read_growth_workspace:"select socialrush_ai.read_growth_workspace(:\'a\'::uuid);",
  save_growth_plan:"select socialrush_ai.save_growth_plan(:\'a\'::uuid,:\'b\',:\'c\'::jsonb,:\'d\'::jsonb);",
  set_growth_task:"select socialrush_ai.set_growth_task(:\'a\'::uuid,:\'b\',:\'c\'::integer,:\'d\'::boolean,:\'e\'::integer);",
  record_mock_attempt:"select to_jsonb(socialrush_ai.record_mock_attempt(:'a'::uuid));",
  reserve_mock_generation:"select socialrush_ai.reserve_mock_generation(:'a'::uuid,:'b',:'c',:'d');",
  finalize_mock_result:"select to_jsonb(socialrush_ai.finalize_mock_result(:'a'::uuid,:'b',:'c'));",
  finish_mock_generation:"select to_jsonb(socialrush_ai.finish_mock_generation(:'a'::uuid,:'b',:'c'));",
  read_mock_generation:"select socialrush_ai.read_mock_generation(:'a'::uuid,:'b');",
  studio_snapshot:"select jsonb_build_object('balance',coalesce((select balance from socialrush_ai.credit_accounts where user_id=:'a'::uuid),0),'history',socialrush_ai.list_mock_history(:'a'::uuid,20));",
  list_mock_history:"select socialrush_ai.list_mock_history(:'a'::uuid,:'b'::integer);",
  recover_one_mock_generation:"select to_jsonb(socialrush_ai.recover_one_mock_generation());",
};
export function psql(sql,values=[]){
  if(process.env.AI_FIXTURE_ONLY!=="1")throw Error("FIXTURE_REQUIRED");
  return new Promise((resolve,reject)=>{
    const args=["-X","-qAt","-v","ON_ERROR_STOP=1","-h","localhost","-U","postgres","-d","ai_credit_fixture"];
    values.forEach((v,i)=>args.push("-v",String.fromCharCode(97+i)+"="+String(v)));
    const child=spawn("psql",args,{env:{PATH:process.env.PATH,PGPASSWORD:process.env.PGPASSWORD},stdio:["pipe","pipe","pipe"]});
    let out="",err="";child.stdout.on("data",x=>out+=x);child.stderr.on("data",x=>err+=x);
    child.on("error",reject);child.on("close",code=>{
      if(code!==0){const m=err.match(/ERROR:\s+([A-Z_]+)/);return reject(Error(m?.[1]??"FIXTURE_SQL_ERROR"));}
      resolve(out.trim());
    });child.stdin.on("error",reject);child.stdin.end(sql+"\n");
  });
}
export async function fixtureCall(name,args){
    if(!Object.hasOwn(queries,name))throw Error("INVALID_FIXTURE_CALL");
    const v=await psql("set role service_role;\n"+queries[name],args);
    return v?JSON.parse(v):null;
}
export function adapter(){return createDurableAdapter(fixtureCall);}
