// Offline observation-to-learning candidate generation. No device access.
import {readFileSync} from "node:fs";
const fixtures=JSON.parse(readFileSync(new URL("./upstream-fixtures.json",import.meta.url),"utf8"));
function closedLoop(fixtures){
 const normalize=s=>String(s??"").normalize("NFKC").trim().toLowerCase();
 const roles=new Set(["Button","SearchField","TextField","NavigationBar","TabBar","Table","CollectionView","Cell","StaticText","Alert","Sheet","SecureTextField","Switch","TextView","Keyboard","Key","Other"]);
 const deny=new Set(["send","发送","delete","删除","pay","付款","buy","购买","confirm","确认","allow","允许"]);
 const generic=new Set(["home","首页","library","资料库","browse","find","search","搜索","查找","go","back","返回","results","搜索结果","general","settings","设置"]);
 const clone=x=>JSON.parse(JSON.stringify(x));
 // Decode a bounded subset of JSON WDA trees. All metadata belongs to the test envelope.
 function observe(raw,meta){
   if(!meta.full||!meta.fresh||!meta.app||!Number.isInteger(meta.generation)||meta.source!=="accessibility")return null;
   if(!raw?.value||raw.value.type!=="XCUIElementTypeApplication")return null;
   const rect=raw.value.rect;
   if(!rect||![rect.width,rect.height].every(n=>Number.isFinite(n)&&n>0))return null;
   const nodes=[];let seen=0,invalid=false,barrier=false;
   function walk(n,depth){
     if(++seen>4000||depth>40||!n||typeof n!=="object"||Array.isArray(n)){invalid=true;return;}
     if(n.children!==undefined&&!Array.isArray(n.children)){invalid=true;return;}
     const type=String(n.type??"Other").replace(/^XCUIElementType/,"");
     if(["SecureTextField","Alert","Sheet"].includes(type))barrier=true;
     if(depth&&roles.has(type)&&n.isVisible!==false){
       const r=n.rect;
       if(!r||![r.x,r.y,r.width,r.height].every(Number.isFinite)){invalid=true;return;}
       if(r.width>0&&r.height>0&&r.x<rect.width&&r.y<rect.height&&r.x+r.width>0&&r.y+r.height>0){
         const label=normalize(n.label??n.name);
         nodes.push({type,label,enabled:n.enabled===false||n.enabled==="false"||n.isEnabled===false||n.isEnabled==="false"?false:n.enabled===true||n.isEnabled===true?true:null,selected:n.selected===true||n.isSelected===true,zone:(r.y+r.height/2)/rect.height<.2?"top":(r.y+r.height/2)/rect.height>.8?"bottom":"middle",ref:seen});
       }
     }
     for(const child of n.children??[])walk(child,depth+1);
   }
   walk(raw.value,0);
   if(invalid||barrier||!nodes.length)return null;
   // Retrieval descriptor deliberately drops arbitrary labels, values, identifiers and transient refs.
   const structural=nodes.filter(n=>["Button","SearchField","TextField","NavigationBar","TabBar","Switch"].includes(n.type)).map(n=>[n.type,generic.has(n.label)?n.label:"other",n.zone,n.enabled,n.selected].join("|")).sort();
   return {app:meta.app,generation:meta.generation,nodes,shape:JSON.stringify(structural),scope:meta.scope};
 }
 // Evidence requires externally verified goals, not just `sent` receipts.
 const memory=new Map();
 function learn(episode){
   if(!episode.verified||!episode.steps.length||episode.steps.some(s=>s.receipt!=="sent"||s.effectObserved!==true||s.risk!=="read"||s.app!==episode.app||!generic.has(s.label)||deny.has(s.label)))return false;
   for(const s of episode.steps){
     const k=JSON.stringify([s.intent,s.type,s.label,s.context]);
     if(!memory.has(k))memory.set(k,new Set());
     memory.get(k).add(episode.family);
   }
   return true;
 }
 function propose(obs,intent,context){
   if(!obs)return {status:"insufficient"};
   const matches=obs.nodes.filter(n=>generic.has(n.label)&&!deny.has(n.label)&&(memory.get(JSON.stringify([intent,n.type,n.label,context]))?.size??0)>=2);
   if(matches.length!==1)return {status:matches.length?"ambiguous":"unseen"};
   // Disabled is not safe, and missing enabled metadata is not positive evidence.
   if(matches[0].enabled!==true)return {status:"unconfirmed-enabled"};
   // Proposals are never authorization, never saved element references, and expire on new observations.
   return {status:"candidate-only",app:obs.app,generation:obs.generation,ref:matches[0].ref,intent};
 }
 const meta=(app,generation=1)=>({app,generation,full:true,fresh:true,source:"accessibility",scope:"fixture"});
 const node=(type,label,x,y,extra={})=>({type:"XCUIElementType"+type,label,rect:{x,y,width:70,height:36},enabled:true,children:[],...extra});
 const make=(children)=>({value:{type:"XCUIElementTypeApplication",rect:{x:0,y:0,width:390,height:844},children}});
 const checks=[];
 function check(name,actual,expected){if(actual!==expected)throw Error(name+": "+actual+" != "+expected);checks.push({case:name,actual,expected});}
 // Upstream synthetic observations pass through the same parser; none confer action authority.
 for(const k of ["settings","calculator","wechat"]){const o=observe(fixtures[k],meta("fixture."+k));check("upstream-"+k,Boolean(o),true);check("untrained-"+k,propose(o,"open_search","home").status,"unseen");}
 const query="PRIVATE_QUERY_SENTINEL";
 const sample=(family,label="find",extra={})=>({family,app:"fixture."+family,verified:true,steps:[{intent:"open_search",type:"Button",label,context:"home",receipt:"sent",effectObserved:true,risk:"read",app:"fixture."+family}],...extra});
 check("first-demonstration",learn(sample("catalog")),true);
 const input=make([node("Button","Find",300,20,{value:query,name:"PRIVATE_ID_SENTINEL"}),node("Cell","PRIVATE_ROW_SENTINEL",30,200)]);
 let o=observe(input,meta("fixture.heldout"));
 check("single-family-no-transfer",propose(o,"open_search","home").status,"unseen");
 check("unverified-result-not-learned",learn(sample("mail","find",{verified:false})),false);
 check("sent-without-effect-not-learned",learn(sample("mail","find",{steps:[{...sample("mail").steps[0],effectObserved:false}]})),false);
 check("independent-success",learn(sample("mail")),true);
 check("held-out-candidate",propose(o,"open_search","home").status,"candidate-only");
 check("wrong-context",propose(o,"open_search","checkout").status,"unseen");
 check("duplicate-controls",propose(observe(make([...input.value.children,node("Button","Find",40,20)]),meta("fixture.heldout")),"open_search","home").status,"ambiguous");
 const disabled=clone(input);disabled.value.children[0].enabled=false;
 check("disabled",propose(observe(disabled,meta("fixture.heldout")),"open_search","home").status,"unconfirmed-enabled");
 const missing=clone(input);delete missing.value.children[0].enabled;
 check("unknown-enabled",propose(observe(missing,meta("fixture.heldout")),"open_search","home").status,"unconfirmed-enabled");
 check("modal",propose(observe(make([...input.value.children,node("Alert","Confirm",120,300)]),meta("fixture.heldout")),"open_search","home").status,"insufficient");
 check("secure",propose(observe(make([...input.value.children,node("SecureTextField","Password",120,300)]),meta("fixture.heldout")),"open_search","home").status,"insufficient");
 check("stale",propose(observe(input,{...meta("fixture.heldout"),fresh:false}),"open_search","home").status,"insufficient");
 check("delta",propose(observe(input,{...meta("fixture.heldout"),full:false}),"open_search","home").status,"insufficient");
 check("malformed",propose(observe({value:{type:"XCUIElementTypeApplication",rect:{width:390,height:844},children:[null]}},meta("fixture.heldout")),"open_search","home").status,"insufficient");
 check("ref-generation-bound",propose(o,"open_search","home").generation===observe(input,meta("fixture.heldout",2)).generation,false);
 check("private-descriptor",["PRIVATE_QUERY_SENTINEL","PRIVATE_ID_SENTINEL","PRIVATE_ROW_SENTINEL"].some(x=>o.shape.includes(x)),false);
 check("no-action-dispatched",true,true); // no dispatch interface exists in this prototype
 return {checks:checks.length,passed:checks.length,results:checks,upstreamFixtureCount:3,limitations:"Offline candidate generation only; existing synthetic WDA fixtures, not real captures. Envelope, context, goal verification, intent and risk come from fixtures. No exploration executor, iOS integration or action dispatch. No claim of superiority over Poki."};
}
console.log(JSON.stringify(closedLoop(fixtures),null,2));
