import {SUBSCRIPTION_PLANS} from "./subscription-fixture.mjs";
export function validateUnifiedCredits(value,planId,cycle){
 const plan=SUBSCRIPTION_PLANS.find(p=>p.id===planId);
 if(!value||!plan||value.planId!==planId||!Number.isInteger(value.cycle)||value.cycle<0||value.cycle>120||(cycle!==undefined&&value.cycle!==cycle)||value.allocation!==plan.credits||!Number.isInteger(value.used)||value.used<0||value.used>plan.credits||value.remaining!==plan.credits-value.used)throw Error("INVALID_UNIFIED_CREDITS");
 return {planId:value.planId,cycle:value.cycle,allocation:value.allocation,used:value.used,remaining:value.remaining};
}
