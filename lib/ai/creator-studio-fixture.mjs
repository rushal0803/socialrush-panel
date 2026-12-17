// Browser-only demonstration state: never read or write customer data.
export const STUDIO_TOOLS=Object.freeze([
 {id:"caption",name:"Caption Generator",description:"Write engaging social captions.",cost:1,icon:"✎"},
 {id:"bio",name:"Bio Generator",description:"Make your profile introduction count.",cost:1,icon:"◎"},
 {id:"reel-script",name:"Reel Script Generator",description:"Plan short-form videos with a clear hook.",cost:2,icon:"▷"},
 {id:"content-calendar",name:"Content Calendar",description:"Organize a week of content ideas.",cost:5,icon:"▦"},
]);
export const STUDIO_LANGUAGES=["English","Hindi","Hinglish"];
export function studioEnabled(env=process.env){
 if(env.VERCEL_ENV==="production")return false;
 return env.SOCIALRUSH_CREATOR_STUDIO_FIXTURE==="1"&&(
  (env.VERCEL_ENV==="preview"&&env.NEXT_PUBLIC_SUPABASE_URL==="https://imcysruvfjsexdppxcwc.supabase.co")||
  (!env.VERCEL_ENV&&env.NEXT_PUBLIC_SUPABASE_URL==="http://localhost:3001"));
}
export const initialStudio=()=>({balance:10,history:[],next:1,output:"",error:""});
export function generateStudio(state,toolId,topic,language){
 const tool=STUDIO_TOOLS.find(t=>t.id===toolId);
 if(!tool||typeof topic!=="string"||!topic.trim()||topic.length>500||!STUDIO_LANGUAGES.includes(language))return {...state,error:"Enter a topic and select a supported language."};
 if(state.balance<tool.cost)return {...state,error:"Not enough demo credits. Reset the fixture to try again."};
 const t=topic.trim();
 const samples={
  caption:"Discover "+t+" — share what makes it special, ask a question and invite your community to respond.",
  bio:t+" | Sharing useful ideas and updates | Follow for more.",
  "reel-script":"Hook: What makes "+t+" worth exploring?\nScene 1: Show a useful detail.\nScene 2: Explain the benefit.\nCTA: Save this idea for later.",
  "content-calendar":"Monday: Introduce "+t+".\nTuesday: Share a tip.\nWednesday: Answer a question.\nThursday: Show behind the scenes.\nFriday: Share a story.\nSaturday: Ask for feedback.\nSunday: Recap the week."
 };
 const content="[MOCK ONLY · "+language+" selected; English fixture]\n"+samples[tool.id];
 return {...state,balance:state.balance-tool.cost,next:state.next+1,output:content,error:"",history:[{id:state.next,name:tool.name,cost:tool.cost,content},...state.history]};
}
