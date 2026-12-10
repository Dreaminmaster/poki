// Standalone synthetic observation retrieval experiment.
function observationExperiment(){
  const normalize=s=>typeof s==="string"?s.normalize("NFKC").trim().toLowerCase():"";
  // Intentionally small, fixed vocabulary for safe structural indexing. Unknown text is never exported.
  const terms=new Map([["search","search"],["find","search"],["搜索","search"],["查找","search"],["back","back"],["返回","back"],["home","home"],["首页","home"],["library","library"],["资料库","library"],["results","results"],["搜索结果","results"],["cancel","cancel"],["取消","cancel"],["confirm","confirm"],["确认","confirm"],["settings","settings"],["设置","settings"]]);
  const roles=new Set(["Button","SearchField","TextField","TabBar","NavigationBar","Table","CollectionView","Cell","StaticText","Alert","Sheet","SecureTextField","Switch"]);
  const structural=new Set(["Button","SearchField","TextField","NavigationBar","TabBar","Alert","Sheet","Switch"]);
  const term=s=>terms.get(normalize(s))??"other";
  // Input fields mirror a subset of Screen.swift Element. Envelope fields are adapter metadata, not existing look() schema.
  function describe(o){
    if(!o||typeof o.app!=="string"||!o.app||!o.full||!o.fresh||o.source!=="accessibility"||!Array.isArray(o.elements)||!(o.width>0&&o.height>0))return {status:"insufficient"};
    if(o.elements.some(e=>e.fromPicture===true||e.type==="SecureTextField"))return {status:"insufficient"};
    const counts=new Map(),barriers=[];
    for(const e of o.elements){
      if(!roles.has(e.type)||!e.frame||![e.frame.x,e.frame.y,e.frame.width,e.frame.height].every(Number.isFinite)||e.frame.width<=0||e.frame.height<=0)continue;
      if(e.frame.x>=o.width||e.frame.y>=o.height||e.frame.x+e.frame.width<=0||e.frame.y+e.frame.height<=0)continue;
      if(e.type==="Alert"||e.type==="Sheet")barriers.push(e.type);
      if(!structural.has(e.type))continue;
      const x=(e.frame.x+e.frame.width/2)/o.width,y=(e.frame.y+e.frame.height/2)/o.height;
      // Coarse position only. Do not export raw geometry, text values, identifiers or element numbers.
      const zone=y<.2?"top":y>.8?"bottom":"middle";
      const horizontal=x<.33?"left":x>.67?"right":"center";
      const key=[e.type,term(e.label),zone,horizontal,e.enabled===false?"disabled":"not-reported-disabled",e.selected===true?"selected":"not-selected"].join("|");
      counts.set(key,(counts.get(key)??0)+1);
    }
    if(!counts.size)return {status:"insufficient"};
    return {status:"hint",app:o.app,tokens:[...counts].sort((a,b)=>a[0].localeCompare(b[0])),barriers:barriers.sort(),version:o.version??null,locale:o.locale??null};
  }
  const key=d=>JSON.stringify([d.app,d.version,d.locale,d.tokens,d.barriers]);
  const index=new Map();
  function add(o,verifiedScreenClass){
    const d=describe(o);if(d.status!=="hint")return false;
    const k=key(d);if(!index.has(k))index.set(k,new Set());
    index.get(k).add(verifiedScreenClass);
    return true;
  }
  function retrieve(o){
    const d=describe(o);if(d.status!=="hint")return "insufficient";
    const known=index.get(key(d));if(!known)return "unseen";
    if(known.size!==1)return "ambiguous";
    return "retrieval-hint";
  }
  const el=(type,label,x,y,extra={})=>({type,label,value:null,identifier:null,frame:{x,y,width:70,height:36},depth:2,node:0,end:0,fromPicture:false,enabled:true,selected:false,...extra});
  const base={app:"fixture.catalog",version:"1",locale:"en",fresh:true,full:true,source:"accessibility",width:400,height:800,elements:[el("NavigationBar","Library",160,10),el("Button","Search",310,10),el("Button","Home",20,735,{selected:true}),el("Cell","Private item A",30,240,{value:"SECRET_VALUE_123",identifier:"PRIVATE_IDENTIFIER_789"}),el("StaticText","12:30",10,20)]};
  const copy=(o)=>JSON.parse(JSON.stringify(o));
  const variant=(f)=>{const o=copy(base);f(o);return o;};
  add(base,"catalog-home");
  const cases=[
    ["same-observation",base,"retrieval-hint"],
    ["dynamic-list-content",variant(o=>{o.elements[3].label="Different private item";o.elements[4].label="12:31";o.elements.push(el("Cell","extra item",30,340));}),"retrieval-hint"],
    ["renumbered-reordered",variant(o=>{o.elements.reverse();o.elements.forEach((e,i)=>{e.node=900+i;e.end=901+i;});}),"retrieval-hint"],
    ["small-coordinate-jitter",variant(o=>{o.elements[1].frame.x-=3;o.elements[1].frame.y+=4;}),"retrieval-hint"],
    ["device-scale",variant(o=>{o.width*=2;o.height*=2;o.elements.forEach(e=>Object.keys(e.frame).forEach(k=>e.frame[k]*=2));}),"retrieval-hint"],
    ["changed-version",variant(o=>o.version="2"),"unseen"],
    ["different-app",variant(o=>o.app="fixture.mail"),"unseen"],
    ["different-locale",variant(o=>o.locale="zh"),"unseen"],
    ["selected-tab-changed",variant(o=>o.elements[2].selected=false),"unseen"],
    ["control-disabled",variant(o=>o.elements[1].enabled=false),"unseen"],
    ["modal-added",variant(o=>o.elements.push(el("Alert","Confirm",120,300))),"unseen"],
    ["duplicate-button",variant(o=>o.elements.push(el("Button","Search",310,10))),"unseen"],
    ["different-role",variant(o=>o.elements[1].type="Switch"),"unseen"],
    ["stale",variant(o=>o.fresh=false),"insufficient"],
    ["delta-only",variant(o=>o.full=false),"insufficient"],
    ["ocr-only",variant(o=>o.source="picture"),"insufficient"],
    ["mixed-ocr",variant(o=>o.elements[1].fromPicture=true),"insufficient"],
    ["secure-field",variant(o=>o.elements.push(el("SecureTextField","Password",120,300,{value:"PASSWORD_SENTINEL"}))),"insufficient"],
    ["missing-app",variant(o=>delete o.app),"insufficient"],
    ["empty-tree",variant(o=>o.elements=[]),"insufficient"]
  ];
  let results=cases.map(([name,o,expected])=>({case:name,expected,actual:retrieve(o)}));
  // An intentionally indistinguishable alternate state must disable retrieval once contradictory evidence is known.
  add(variant(o=>o.elements[3].label="Another record"),"different-record-view");
  results.push({case:"known-structural-collision",expected:"ambiguous",actual:retrieve(base)});
  // An unseen collision cannot be detected by a lossy fingerprint. This must remain a hint only.
  const descriptor=JSON.stringify(describe(base));
  for(const sentinel of ["SECRET_VALUE_123","PRIVATE_IDENTIFIER_789","Private item A","12:30"])if(descriptor.includes(sentinel))throw Error("private field retained");
  for(const r of results)if(r.actual!==r.expected)throw Error(r.case);
  return {cases:results.length,passed:results.length,results,privacySentinelsExcluded:4,limitations:"Synthetic Element-shaped fixtures only; no real captured trees, parser integration, state identity or safety inference. Unknown structural collisions remain possible. Enabled defaults in Poki are not authorization. The descriptor is a retrieval hint only; actual targets and goal require fresh independent verification."};
}
console.log(JSON.stringify(observationExperiment(), null, 2));
