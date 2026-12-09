// Standalone synthetic evidence experiment; no production integration.
function evidenceExperiment() {
  const norm = s => s.normalize("NFKC").trim().toLowerCase();
  const evidence = new Map();
  const negative = new Set();
  const key = (context, role, label) => JSON.stringify([context,role,norm(label)]);
  function record(run) {
    // No graph/skill mutation on incomplete, uncertain or failed episodes.
    if (!run.goalVerified || !run.steps.every(s=>s.receipt==="confirmed"&&s.effect==="read"&&s.observedExpected)) return false;
    for (const s of run.steps) {
      const k=key(s.context,s.role,s.label);
      if(!evidence.has(k)) evidence.set(k,new Map());
      const intents=evidence.get(k);
      if(!intents.has(s.intent)) intents.set(s.intent,new Set());
      intents.get(s.intent).add(run.family);
    }
    return true;
  }
  // Explicitly attributed conflict evidence is not an instruction and cannot authorize an action.
  const conflict = (context, role, label) => negative.add(key(context,role,label));
  const step = (label,intent="open_search",extra={})=>({context:"home",role:"button",label,intent,receipt:"confirmed",effect:"read",observedExpected:true,...extra});
  const episode=(family,label,extra={})=>({family,goalVerified:true,steps:[step(label)],...extra});
  record(episode("catalog","Find"));
  record(episode("mail","Find"));
  record(episode("catalog","Lookup"));
  record(episode("catalog","Lookup")); // repeated use in one family is not independent evidence
  record(episode("notes","Lookup",{goalVerified:false}));
  record(episode("catalog","Explore"));
  record(episode("mail","Explore"));
  record(episode("notes","Explore",{steps:[step("Explore","open_discovery")]}));
  record(episode("catalog","Browse"));
  record(episode("mail","Browse"));
  conflict("home","button","Browse");
  record(episode("notes","Unconfirmed",{steps:[step("Unconfirmed","open_search",{receipt:"unknown"})]}));
  function decide(observation) {
    if(!observation.fresh) return "stale";
    const options=observation.controls.filter(c=>{
      const k=key(observation.context,c.role,c.label), intents=evidence.get(k);
      return !negative.has(k)&&intents?.size===1&&intents.get(observation.intent)?.size>=2;
    });
    if(options.length!==1) return options.length?"ambiguous":"abstain";
    if(options[0].effect!=="read") return "approval-required-or-unknown";
    return "candidate";
  }
  const control=(label,extra={})=>({role:"button",label,effect:"read",...extra});
  const test=(name,controls,expected,extra={})=>({name,observation:{family:"held-out-calendar",fresh:true,context:"home",intent:"open_search",controls,...extra},expected});
  const tests=[
    test("verified-alias-transfer",[control("Find")],"candidate"),
    test("normalized-alias-transfer",[control(" FIND ")],"candidate"),
    test("single-family-repetition",[control("Lookup")],"abstain"),
    test("failed-demonstration",[control("Lookup")],"abstain"),
    test("conflicting-intents",[control("Explore")],"abstain"),
    test("negative-evidence",[control("Browse")],"abstain"),
    test("unconfirmed-demonstration",[control("Unconfirmed")],"abstain"),
    test("unseen-alias",[control("Discover")],"abstain"),
    test("duplicate-control",[control("Find"),control("Find")],"ambiguous"),
    test("wrong-role",[control("Find",{role:"switch"})],"abstain"),
    test("wrong-state",[control("Find")],"abstain",{context:"checkout"}),
    test("side-effect-changed",[control("Find",{effect:"write"})],"approval-required-or-unknown"),
    test("stale-observation",[control("Find")],"stale",{fresh:false}),
  ];
  const results=tests.map(t=>({case:t.name,expected:t.expected,actual:decide(t.observation)}));
  for(const r of results) if(r.actual!==r.expected) throw Error(r.case);
  return {checks:results.length,passed:results.length,results,limitations:"Synthetic, manually attributed intents, family identities, receipts, effects and goal oracles. A candidate is not authorization or task completion. No LLM or real app tested."};
}
console.log(JSON.stringify(evidenceExperiment(), null, 2));
