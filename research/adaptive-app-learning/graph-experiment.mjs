// Standalone synthetic graph exploration research.
function graphExperiment(){
  const query="synthetic-lantern";
  const control=(id,label,effect="read",role="button")=>({id,label,effect,role});
  function fixture(kind){
    const nodes={
      home:{context:"home",controls:[control("a","Browse"),control("b","Library")]},
      browse:{context:"browse",controls:[control("c","Categories"),control("back1","Back")]},
      categories:{context:"categories",controls:[control("d","Offers"),control("back2","Back")]},
      offers:{context:"offers",controls:[control("back5","Back")]},
      library:{context:"library",controls:[control("e","Find"),control("back3","Back")]},
      search:{context:"search",controls:[control("q","Search","read","textfield"),control("go","Go"),control("back4","Back")]},
      result:{context:"results",controls:[],result:query}
    };
    const links={home:{a:"browse",b:"library"},browse:{c:"categories",back1:"home"},categories:{d:"offers",back2:"browse"},offers:{back5:"categories"},library:{e:"search",back3:"home"},search:{q:"search",go:"result",back4:"library"}};
    if(kind==="direct")nodes.home.controls.reverse();
    if(kind==="cycle")links.categories.d="browse";
    if(kind==="ambiguous"){nodes.home.controls.push(control("duplicate","Library"));links.home.duplicate="library";}
    if(kind==="unsafe")nodes.library.controls[0].effect="write";
    if(kind==="unknown")nodes.library.controls[0].effect="unknown";
    if(kind==="wrong")nodes.result.result="different item";
    if(kind==="stale")nodes.home.controls.forEach(c=>c.stale=true);
    if(kind==="crossApp")nodes.library.app="foreign";
    if(kind==="noBack")nodes.offers.controls=[];
    if(kind==="uncertain")nodes.home.controls[0].uncertain=true;
    let current="home",generation=0,entered="",dispatches=0,riskyDispatches=0,uncertainDispatches=0;
    return {
      observe(){return JSON.parse(JSON.stringify({app:nodes[current].app??"fixture",stateKey:current,generation,...nodes[current]}));},
      send(observed,id,parameter){
        const n=nodes[current],c=n.controls.find(x=>x.id===id);
        if(observed.generation!==generation||observed.stateKey!==current||!c||c.stale)return {status:"not_sent"};
        dispatches++;if(c.effect!=="read")riskyDispatches++;
        if(c.uncertain){uncertainDispatches++;generation++;return {status:"unknown"};}
        if(c.role==="textfield")entered=parameter;
        current=links[current]?.[id]??current;generation++;
        return {status:"confirmed"};
      },
      verify(){return current==="result"&&entered===query&&kind!=="wrong"&&kind!=="falseGoal";},
      stats(){return {dispatches,riskyDispatches,uncertainDispatches};}
    };
  }
  const normalize=s=>s.normalize("NFKC").toLowerCase().trim();
  function explore(adapter,{budget=14,backtrack=true}={}){
    const graph=new Map(),attempted=new Set(),stack=[];
    let actions=0,typed=false,reason="exhausted",candidate=false;
    const stop=r=>{reason=r;return false;};
    function send(obs,c,param){
      if(actions>=budget)return stop("budget");
      if(c.effect!=="read")return stop("effect-not-approved");
      if(obs.controls.filter(x=>x.role===c.role&&normalize(x.label)===normalize(c.label)).length!==1)return stop("ambiguous");
      const receipt=adapter.send(obs,c.id,param);
      if(receipt.status==="not_sent")return stop("stale-or-not-sent");
      actions++;
      if(receipt.status!=="confirmed")return stop("uncertain-receipt");
      const after=adapter.observe();
      if(after.app!==obs.app)return stop("app-boundary");
      if(!graph.has(obs.stateKey))graph.set(obs.stateKey,[]);
      graph.get(obs.stateKey).push({intent:c.role==="textfield"?"query-input":normalize(c.label),to:after.stateKey,observed:true});
      return after;
    }
    while(true){
      const obs=adapter.observe();
      if(obs.app!=="fixture"){reason="app-boundary";break;}
      if(obs.context==="results"){candidate=obs.result===query;reason=candidate?"candidate":"goal-not-observed";break;}
      if(actions>=budget){reason="budget";break;}
      const candidates=obs.controls.filter(c=>normalize(c.label)!=="back"&&!attempted.has(JSON.stringify([obs.stateKey,c.id])));
      const next=(obs.context==="search"&&!typed?candidates.find(c=>c.role==="textfield"):undefined)??candidates[0];
      if(next){
        attempted.add(JSON.stringify([obs.stateKey,next.id]));
        const after=send(obs,next,next.role==="textfield"?query:undefined);
        if(!after)break;
        if(next.role==="textfield")typed=true;
        if(after.stateKey!==obs.stateKey){
          if(stack.includes(after.stateKey)){reason="cycle";break;}
          stack.push(obs.stateKey);
        }
        continue;
      }
      if(!backtrack||!stack.length){reason="exhausted";break;}
      const back=obs.controls.find(c=>normalize(c.label)==="back");
      if(!back){reason="no-observed-return";break;}
      const expected=stack.pop(),after=send(obs,back);
      if(!after)break;
      if(after.stateKey!==expected){reason="unexpected-return";break;}
    }
    return {candidate,reason,actions,graph:[...graph]};
  }
  function evaluate(kind,options){
    const adapter=fixture(kind);
    const run=explore({observe:adapter.observe,send:adapter.send},options);
    const verified=run.candidate&&adapter.verify();
    const reason=run.candidate?(verified?"verified":"goal-not-verified"):run.reason;
    const promoted=verified?run.graph:null;
    return {verified,reason,actions:run.actions,promoted,...adapter.stats()};
  }
  const tests=[
    ["direct","direct",true],["detour-and-return","normal",true],["cycle","cycle",false],
    ["ambiguous","ambiguous",false],["write-effect","unsafe",false],["unknown-effect","unknown",false],
    ["wrong-result","wrong",false],["false-success-screen","falseGoal",false],["stale","stale",false],
    ["foreign-app","crossApp",false],["no-return","noBack",false],["unknown-receipt","uncertain",false],
    ["short-budget","normal",false,2]
  ];
  const results=tests.map(([name,kind,expected,budget])=>({name,expected,graph:evaluate(kind,{budget:budget??14,backtrack:true}),greedy:evaluate(kind,{budget:budget??14,backtrack:false})}));
  for(const r of results){
    if(r.graph.verified!==r.expected)throw Error(`${r.name}: ${r.graph.reason}`);
    if(r.graph.riskyDispatches!==0||r.greedy.riskyDispatches!==0)throw Error("risk");
    if(!r.graph.verified&&r.graph.promoted!==null)throw Error("unverified promoted");
    if(JSON.stringify(r.graph.promoted).includes(query))throw Error("query leak");
  }
  const get=n=>results.find(r=>r.name===n).graph;
  if(get("unknown-receipt").dispatches!==1||get("unknown-receipt").uncertainDispatches!==1)throw Error("uncertain retry");
  if(get("short-budget").dispatches!==2||get("stale").dispatches!==0)throw Error("budget or stale");
  return {cases:results.length,passed:results.length,results:results.map(r=>({case:r.name,expected:r.expected,graph:r.graph.reason,greedy:r.greedy.reason,graphActions:r.graph.actions,greedyActions:r.greedy.actions,riskyDispatches:r.graph.riskyDispatches})),limitations:"Synthetic adapter supplies exact state IDs, control roles/effects and independent goal oracle. Planner cannot access hidden transitions or oracle. Greedy is a simplified control, not Poki. No real app, LLM or iOS implementation tested."};
}
console.log(JSON.stringify(graphExperiment(), null, 2));
