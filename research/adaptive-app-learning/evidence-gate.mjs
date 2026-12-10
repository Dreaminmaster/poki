// Mock offline gate; never dispatches or grants approval.
export function makeGate(verifyCurrent,now){
  // Trusted functions must be wired by the host, not supplied by a model or UI text.
  // In this experiment they are mocks, not real OS attestations or approval grants.
  const fields=["app","build","locale","session","pane","generation","observationId","ref","intent","action"];
  const valid=s=>s&&["app","build","locale","session","pane","observationId","intent"].every(k=>typeof s[k]==="string"&&s[k].length>0)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&Number.isSafeInteger(s.ref)&&s.ref>0&&s.intent==="open_search"&&s.action==="tap";
  const same=(a,b)=>valid(a)&&valid(b)&&fields.every(k=>a[k]===b[k]);
  const used=new Set();
  function review(candidate,current){
    const stop=reason=>({status:"withhold",reason});
    if(!same(candidate,current)||current.fresh!==true||current.full!==true||current.source!=="accessibility"||current.modal!==false||current.secure!==false)return stop("fresh-scope-required");
    let result;
    try{result=verifyCurrent(Object.fromEntries(fields.map(k=>[k,current[k]])));}catch{return stop("verifier-unavailable");}
    // Missing/uncertain evidence is not an approval. A claimed read-only effect from the model is ignored.
    if(!result||result.effect!=="read-only-navigation"||result.targetUnique!==true||result.currentBinding!==true||result.userTaskAllows!==true)return stop("independent-evidence-required");
    if(!same(result.scope,current)||typeof result.id!=="string"||!result.id)return stop("evidence-scope-mismatch");
    const t=now();
    if(!Number.isFinite(t)||!Number.isFinite(result.issuedAt)||!Number.isFinite(result.expiresAt)||result.issuedAt>t||result.expiresAt<=t||result.expiresAt-result.issuedAt>5000)return stop("expired-evidence");
    if(used.has(result.id))return stop("replayed-evidence");
    used.add(result.id);
    // No dispatch and no approval token. A new observation and existing Poki safety review are still necessary.
    return {status:"eligible-for-core-review",reason:"independent-evidence-matched"};
  }
  return {review};
}
