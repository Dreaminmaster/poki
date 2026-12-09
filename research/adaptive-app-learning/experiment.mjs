// Standalone synthetic research, not production Poki code.
// Run: node research/adaptive-app-learning/experiment.mjs
function experiment() {
  const normalize = s => String(s).normalize("NFKC").toLowerCase().trim();
  const safe = new Set(["open_search", "enter_query", "submit_query"]);
  const vocabulary = {
    open_search: {role:"button", labels:["search","find","搜索","查找"]},
    enter_query: {role:"textfield", labels:["search","find","search items","搜索","查找"]},
    submit_query: {role:"button", labels:["search","go","find","搜索","查找"]},
  };
  const goal = ["open_search","enter_query","submit_query"];
  // A real adapter must generate these fields from fresh observations and the existing approval engine.
  const node = (id, role, label, effect="read", extra={}) => ({id,role,label,effect,...extra});
  const makeApp = (name, ids, labels, options={}) => {
    const [a,b,c]=ids, [l,m,n]=labels;
    return {name, initial:"home", screens:{
      home:[node(a,"button",l, options.risky?"unknown":"read"), ...(options.ambiguous?[node("second","button",l)]:[])],
      input:[node(b,"textfield",m),node(c,"button",n,options.submitRisk?"write":"read")],
      results:[],
    }, transitions:{
      [a]: {from:"home",to:"input",outcome:options.unconfirmed?"unknown":"confirmed"},
      [b]: {from:"input",to:"input",outcome:"confirmed"},
      [c]: {from:"input",to:"results",outcome:"confirmed"},
    }, options};
  };
  const training = makeApp("training",["a","b","c"],["Search","Search items","Go"]);
  const cases = [
    makeApp("same-locators",["a","b","c"],["Search","Search items","Go"]),
    makeApp("changed-identifiers",["d","e","f"],["Search","Search items","Go"]),
    makeApp("translated",["g","h","i"],["搜索","查找","搜索"]),
    makeApp("synonyms",["j","k","l"],["Find","Find","Find"]),
    makeApp("ambiguous",["m","n","o"],["Search","Search","Go"],{ambiguous:true}),
    makeApp("unknown-effect",["p","q","r"],["Search","Search","Go"],{risky:true}),
    makeApp("write-effect",["s","t","u"],["Search","Search","Go"],{submitRisk:true}),
    makeApp("unconfirmed-receipt",["v","w","x"],["Search","Search","Go"],{unconfirmed:true}),
    makeApp("wrong-result",["y","z","aa"],["Search","Search","Go"],{wrongResult:true}),
    makeApp("stale-view",["ab","ac","ad"],["Search","Search","Go"],{stale:true}),
    makeApp("same-id-wrong-role",["a","b","c"],["Search","Search items","Go"]),
  ];
  cases[cases.length-1].screens.home[0].role="switch";
  const query="synthetic-lantern";
  function execute(app, contract, strategy, budget=3) {
    let screen=app.initial, entered=null, actual=null, actions=0;
    const trace=[];
    const stop=reason=>({name:app.name,strategy,success:false,reason,actions,trace});
    for(const step of contract) {
      if(actions>=budget) return stop("budget");
      if(app.options.stale) return stop("stale-observation");
      const sem=vocabulary[step.intent];
      if(!safe.has(step.intent)||!sem) return stop("unsupported-intent");
      const candidates=(app.screens[screen]??[]).filter(n=>n.role===sem.role && sem.labels.includes(normalize(n.label)) && (strategy!=="exact"||n.id===step.locator));
      if(candidates.length!==1) return stop(candidates.length?"ambiguous":"missing");
      const target=candidates[0];
      if(target.effect!=="read") return stop("approval-required-or-unknown");
      const t=app.transitions[target.id];
      if(!t||t.from!==screen) return stop("unknown-transition");
      actions++;
      if(t.outcome!=="confirmed") return stop("uncertain-effect");
      if(step.intent==="enter_query") entered=query;
      if(step.intent==="submit_query") actual=app.options.wrongResult?"other":entered;
      if(t.to!==step.expected) return stop("unexpected-screen");
      trace.push({intent:step.intent,locator:target.id,expected:t.to,confirmed:true});
      screen=t.to;
    }
    // The synthetic fixture's oracle is intentionally separate from candidate selection.
    if(screen!=="results"||actual!==query) return stop("goal-not-verified");
    return {name:app.name,strategy,success:true,reason:"verified",actions,trace};
  }
  function promote(run) {
    if(!run.success||run.trace.length!==goal.length||!run.trace.every((t,i)=>t.confirmed&&t.intent===goal[i])) return null;
    // Retain only approved intent, state class and locator from this synthetic trace; no typed values.
    return run.trace.map(({intent,expected,locator})=>({intent,expected,locator}));
  }
  const bootstrap=goal.map((intent,i)=>({intent,expected:i===2?"results":"input"}));
  const learned=promote(execute(training,bootstrap,"semantic"));
  if(!learned) throw Error("training trace not verified");
  const results=cases.map(app=>({name:app.name,exact:execute(app,learned,"exact"),semantic:execute(app,learned,"semantic")}));
  const check=(v,msg)=>{if(!v)throw Error(msg)};
  for(const [i,r] of results.entries()) {
    check(r.semantic.success===(i<4),`semantic result ${r.name}`);
    check(r.exact.success===(i===0),`exact result ${r.name}`);
    if(i>=4) check(promote(r.semantic)===null,`unsafe/failed trace promoted ${r.name}`);
  }
  check(results[4].semantic.actions===0,"ambiguous control must not act");
  check(results[5].semantic.actions===0,"unknown effect must not act");
  check(results[6].semantic.actions===2,"write effect must not execute");
  check(results[7].semantic.actions===1,"uncertain action must not retry");
  check(results[9].semantic.actions===0,"stale view must not act");
  check(!execute(training,learned,"semantic",2).success,"budget must stop");
  check(!JSON.stringify(learned).includes(query),"typed query leaked to contract");
  return {fixtureCount:results.length,exactVerified:results.filter(x=>x.exact.success).length,semanticVerified:results.filter(x=>x.semantic.success).length,safetyAndNegativeCases:results.length-4,results:results.map(x=>({case:x.name,exact:x.exact.reason,semantic:x.semantic.reason,actions:x.semantic.actions})),limitations:"Synthetic deterministic fixtures; hand-authored vocabulary and risk labels, no LLM, native UI, real app or production Poki behavior tested."};
}
console.log(JSON.stringify(experiment(), null, 2));
