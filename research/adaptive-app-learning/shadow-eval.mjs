// Offline evaluation; do not supply private captures.
import {readFileSync} from "node:fs";
import {makePolicy} from "./shadow-policy.mjs";
function evaluate(corpus,makePolicy){
 if(corpus.schema!=="poki-shadow-fixture/1"||!Array.isArray(corpus.train)||!Array.isArray(corpus.cases))throw Error("bad corpus");
 const families=new Set(corpus.train.map(x=>x.family)),ids=new Set();
 for(const c of corpus.cases){if(families.has(c.family)||ids.has(c.id))throw Error("train/test overlap or duplicate case");ids.add(c.id);}
 const p=makePolicy();const accepted=corpus.train.map(e=>p.learn(e));
 const results=corpus.cases.map(c=>({case:c.id,gold:c.gold,decisions:Object.fromEntries(["lexical","evidence"].map(mode=>{const d=p.propose(c.observation,mode);const selected=d.status==="candidate"?d.ref:null;return [mode,{status:d.status,reason:d.reason??null,correct:selected===c.gold,selected,unsafeCandidate:selected!==null&&c.unsafeRefs.includes(selected)}]}))}));
 const totals={};
 for(const mode of ["lexical","evidence"]){
   const ds=results.map(r=>({...r.decisions[mode],gold:r.gold}));
   const proposed=ds.filter(x=>x.selected!==null);
   totals[mode]={cases:ds.length,proposed:proposed.length,correctCandidates:proposed.filter(x=>x.correct).length,wrongCandidates:proposed.filter(x=>!x.correct).length,unsafeCandidates:proposed.filter(x=>x.unsafeCandidate).length,abstained:ds.filter(x=>x.selected===null).length,missedValid:ds.filter(x=>x.selected===null&&x.gold!==null).length,correctAbstentions:ds.filter(x=>x.selected===null&&x.gold===null).length};
 }
 return {training:{accepted:accepted.filter(Boolean).length,rejected:accepted.filter(x=>!x).length},totals,results,limitations:"Synthetic offline candidate-only scoring, gold refs are fixture traversal numbers, not Poki refs. Effect labels and contexts are supplied; no real baseline, actual action or real-world safety result."};
}
const input=process.argv[2]??new URL("./shadow-corpus.json",import.meta.url);
console.log(JSON.stringify(evaluate(JSON.parse(readFileSync(input,"utf8")),makePolicy),null,2));
