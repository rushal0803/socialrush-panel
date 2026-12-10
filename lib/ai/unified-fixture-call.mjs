// Select one backend at server startup for the explicit secure unified fixture mode.
// Unknown operations fail closed; there is no fallback to separate credit pools.
const names=Object.freeze({
 record_mock_attempt:"record_mock_attempt",
 recover_one_mock_generation:"recover_one_unified_generation",
 reserve_mock_generation:"reserve_unified_generation",
 read_mock_generation:"read_unified_generation",
 studio_snapshot:"unified_studio_snapshot",
 read_mock_subscription:"read_unified_subscription",
 apply_mock_subscription:"apply_unified_subscription",
 read_growth_workspace:"read_unified_growth",
 save_growth_plan:"save_unified_growth",
 set_growth_task:"task_unified_growth",
 read_mock_agency:"read_unified_agency",
 apply_mock_agency:"apply_unified_agency",
});
export function unifiedCall(call){
 return (name,args)=>{
  if(name==="finalize_mock_result")return call("finish_unified_generation",[args[0],args[1],"complete",args[2]]);
  if(name==="finish_mock_generation"&&args[2]==="refund")return call("finish_unified_generation",[args[0],args[1],"refund",""]);
  if(!Object.hasOwn(names,name))throw Error("INVALID_UNIFIED_CALL");
  return call(names[name],args);
 };
}
