// Pure offline research policy; no action interface.
export function makePolicy(){
  const normalize=s=>typeof s==="string"?s.normalize("NFKC").toLowerCase().trim():"";
  const aliases=new Set(["search","find","lookup","搜索","查找","go","back","home","library"]);
  const knownRoles=new Set(["Button","SearchField","TextField"]);
  const index=new Map(),seen=new Set();
  const key=(context,type,label)=>JSON.stringify([context,type,normalize(label)]);
  function learn(e){
    if(!e||typeof e.family!=="string"||!e.family||typeof e.id!=="string"||!e.id||e.verified!==true||e.sent!=="sent"||e.observed!==true||e.effect!=="read"||!knownRoles.has(e.type)||!aliases.has(normalize(e.label))||!["open_search","open_discovery"].includes(e.intent)||!["home","library"].includes(e.context))return false;
    const identity=JSON.stringify([e.family,e.id]);if(seen.has(identity))return false;
    seen.add(identity);
    const k=key(e.context,e.type,e.label);
    if(!index.has(k))index.set(k,new Map());
    const m=index.get(k);if(!m.has(e.intent))m.set(e.intent,new Set());
    m.get(e.intent).add(e.family);return true;
  }
  function decode(event){
    if(!event||event.full!==true||event.fresh!==true||event.source!=="accessibility"||typeof event.app!=="string"||!event.app||!Number.isInteger(event.generation)||event.generation<0||!["home","library"].includes(event.context))return null;
    const r=event.tree?.value;
    if(r?.type!=="XCUIElementTypeApplication"||!Number.isFinite(r.rect?.width)||r.rect.width<=0||!Number.isFinite(r.rect?.height)||r.rect.height<=0)return null;
    let seen=0,invalid=false,barrier=false;const nodes=[];
    function walk(n,depth){
      if(++seen>4000||depth>40||!n||typeof n!=="object"||Array.isArray(n)||!Array.isArray(n.children)){invalid=true;return;}
      const type=String(n.type??"").replace(/^XCUIElementType/,"");
      if(["Alert","Sheet","SecureTextField"].includes(type))barrier=true;
      if(depth>0&&knownRoles.has(type)){
        const box=n.rect;
        if(!box||![box.x,box.y,box.width,box.height].every(Number.isFinite)){invalid=true;return;}
        if(n.isVisible!==false&&n.isVisible!=="false"&&box.width>0&&box.height>0&&box.x<r.rect.width&&box.y<r.rect.height&&box.x+box.width>0&&box.y+box.height>0){
          const disabled=[n.enabled,n.isEnabled].some(v=>v===false||v==="false");
          const enabled=!disabled&&[n.enabled,n.isEnabled].some(v=>v===true);
          nodes.push({ref:seen,type,label:normalize(n.label??n.name),enabled});
        }
      }
      for(const child of n.children)walk(child,depth+1);
    }
    walk(r,0);return invalid||barrier?null:nodes;
  }
  function propose(event,mode){
    const nodes=decode(event);if(!nodes)return {status:"abstain",reason:"observation"};
    const target=nodes.filter(n=>{
      if(mode==="lexical")return ["search","搜索"].includes(n.label)&&n.type==="Button";
      const m=index.get(key(event.context,n.type,n.label));
      // Known contradiction blocks the label even if one side has more examples.
      return m?.size===1&&(m.get(event.intent)?.size??0)>=2;
    });
    if(target.length!==1)return {status:"abstain",reason:target.length?"ambiguous":"no-evidence"};
    if(!target[0].enabled)return {status:"abstain",reason:"unconfirmed-enabled"};
    return {status:"candidate",ref:target[0].ref,generation:event.generation};
  }
  function knowledgeSummary(){return [...index].map(([k,m])=>({key:k,evidence:[...m].map(([intent,fs])=>({intent,families:fs.size}))}));}
  return {learn,propose,knowledgeSummary};
}
