// Brain region atlas: a region table linked to a 3D brain.
// THREE is loaded by index.html. Region ids are 'dk:<n>' (Desikan-Killiany) or 'jb:<n>' (Julich-Brain).
(async()=>{
const $=i=>document.getElementById(i), HOT=0x14c8b4;
const getFile=async u=>{const r=await fetch(u); if(!r.ok)throw new Error(`${u}: ${r.status}`); return r};
const DATA=await (await getFile('data/regions.json')).json();
const BY={}; for(const a of ['dk','jb']) for(const r of DATA[a]) BY[r.id]=r;
const SIDE={L:'Left',R:'Right','':''};
const size=r=>r.v!=null?(r.v>=1000?(r.v/1000).toFixed(1)+' cm³':Math.round(r.v)+' mm³'):(r.a>=100?(r.a/100).toFixed(1)+' cm²':r.a+' mm²');
let atlas='dk', sel=null, sort={k:null,d:1}, userGhost=false;

// ---------- table
const rowsEl=$('rows');
function draw(){
  const q=$('q').value.trim().toLowerCase().split(/\s+/).filter(Boolean), h=$('hemi').value;
  let L=DATA[atlas].filter(r=>(!h||r.s===h)&&q.every(w=>(r.n+' '+r.id+' '+SIDE[r.s]).toLowerCase().includes(w)));
  const f={n:r=>r.n.toLowerCase(),s:r=>r.s,x:r=>r.p[0],z:r=>r.v??r.a}[sort.k];
  if(f) L=[...L].sort((a,b)=>(f(a)<f(b)?-1:f(a)>f(b)?1:0)*sort.d);
  rowsEl.replaceChildren(...L.map(r=>{
    const tr=document.createElement('tr'); tr.dataset.id=r.id; tr.setAttribute('aria-selected',sel===r.id);
    const c=(t,k)=>{const d=document.createElement('td'); d.textContent=t; if(k)d.className=k; return d};
    const n=document.createElement('td'), b=document.createElement('button'), i=document.createElement('span');
    b.className='pick'; b.textContent=r.n; i.className='id'; i.textContent=r.id; n.append(b,i);
    tr.append(n,c(SIDE[r.s]),c(r.p.join(', '),'num'),c(size(r),'num')); return tr;
  }));
  $('count').textContent=L.length?`${L.length} of ${DATA[atlas].length} regions. Click a row or the brain. The white dot is the MNI point.`:'No regions match. Try a shorter word or the other tab.';
}
function setAtlas(a){
  atlas=a; for(const b of $('tabs').children) b.setAttribute('aria-pressed',b.dataset.a===a);
  $('szh').textContent=a==='dk'?'Volume':'Size'; draw(); paint();
}
rowsEl.addEventListener('click',e=>{const t=e.target.closest('tr'); if(t) select(t.dataset.id)});
rowsEl.addEventListener('keydown',e=>{
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
  const t=e.target.closest('tr'), n=t&&(e.key==='ArrowDown'?t.nextElementSibling:t.previousElementSibling);
  if(n){e.preventDefault(); n.querySelector('button').focus(); select(n.dataset.id)}
});
document.querySelector('thead').addEventListener('click',e=>{const k=e.target.dataset.s; if(k){sort=sort.k===k?{k,d:-sort.d}:{k,d:1}; draw()}});
$('tabs').addEventListener('click',e=>{const a=e.target.dataset.a; if(a&&a!==atlas){$('q').value=''; setAtlas(a)}});
$('q').addEventListener('input',draw); $('hemi').addEventListener('change',draw);

// ---------- scene
let renderer,scene,camera,ctl,mesh={},lit=null,dot,fly=null,dirty=true,ready=false;
const stage=$('stage'), CENTER=new THREE.Vector3(0,8,20), CTX=['dk_8','dk_47','dk_16'];
const toView=p=>new THREE.Vector3(p[0],p[2],-p[1]);   // MNI (x right, y front, z up) -> three.js (y up)
const lin=h=>new THREE.Color(h).convertSRGBToLinear(), TISSUE=lin(0x818da1), DEEP=lin(0x465064);
function fail(t){$('load').textContent=t; $('load').hidden=false; $('load').style.display='grid'}
function init(){
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});
  renderer.outputEncoding=THREE.sRGBEncoding; renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
  stage.prepend(renderer.domElement);
  scene=new THREE.Scene(); camera=new THREE.PerspectiveCamera(32,1,10,2000); scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xfff4ee,0x4a3050,.62));
  const key=new THREE.DirectionalLight(0xffffff,.72), rim=new THREE.DirectionalLight(0xd9c4ff,.3);
  key.position.set(-120,190,160); rim.position.set(200,40,-60); camera.add(key,rim); camera.add(key.target,rim.target); key.target.position.set(0,0,-400); rim.target.position.set(0,0,-400);
  ctl=new THREE.OrbitControls(camera,renderer.domElement); ctl.target.copy(CENTER); ctl.enablePan=false; ctl.enableDamping=true; ctl.dampingFactor=.12; ctl.minDistance=130; ctl.maxDistance=800;
  ctl.addEventListener('change',()=>dirty=true); ctl.addEventListener('start',()=>fly=null);
  dot=new THREE.Mesh(new THREE.SphereGeometry(1.7,20,14),new THREE.MeshBasicMaterial({color:0xffffff,depthTest:false,transparent:true})); dot.renderOrder=9; dot.visible=false; scene.add(dot);
  const ro=new ResizeObserver(fit); ro.observe(stage); fit();
  camera.position.copy(CENTER).add(new THREE.Vector3(-.86,.3,-.4).setLength(dist()));
  let dx=0,dy=0; const cv=renderer.domElement;
  cv.addEventListener('pointerdown',e=>{dx=e.clientX;dy=e.clientY});
  cv.addEventListener('pointerup',e=>{if(Math.hypot(e.clientX-dx,e.clientY-dy)<6)pick(e)});
  requestAnimationFrame(loop);
}
const dist=()=>camera.aspect<1.05?455/Math.max(camera.aspect,.6):430;
function fit(){const w=stage.clientWidth,h=stage.clientHeight; if(!w||!h)return; renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix(); dirty=true}
function loop(t){
  requestAnimationFrame(loop);
  if(fly){
    const k=Math.min(1,(t-fly.t)/fly.ms), e=k<.5?2*k*k:1-((2-2*k)**2)/2;
    const s=new THREE.Spherical(fly.a.radius+(fly.b.radius-fly.a.radius)*e,fly.a.phi+(fly.b.phi-fly.a.phi)*e,fly.a.theta+fly.dth*e);
    camera.position.setFromSpherical(s).add(CENTER); camera.lookAt(CENTER); dirty=true; if(k>=1)fly=null;
  } else ctl.update();
  if(dirty){dirty=false; renderer.render(scene,camera)}
}
function goto(dir){
  const a=new THREE.Spherical().setFromVector3(camera.position.clone().sub(CENTER)), b=new THREE.Spherical().setFromVector3(dir.clone().setLength(dist())); b.makeSafe(); b.phi=Math.min(Math.max(b.phi,.02),Math.PI-.02);
  let dth=(b.theta-a.theta)%(2*Math.PI); if(dth>Math.PI)dth-=2*Math.PI; if(dth<-Math.PI)dth+=2*Math.PI;
  fly={a,b,dth,t:performance.now(),ms:matchMedia('(prefers-reduced-motion:reduce)').matches?1:650};
}
const V3=(x,y,z)=>new THREE.Vector3(x,y,z), VIEW={L:V3(-1,.08,0),R:V3(1,.08,0),T:V3(0,1,.02),B:V3(0,-1,.02),F:V3(0,.1,-1),P:V3(0,.1,1)};

// ---------- colors
const color=k=>new THREE.Color().setHSL((k*.618034)%1,.5,.55+.14*((k*7)%5)/5).convertSRGBToLinear();
function paint(){
  if(!ready)return;
  const all=$('tint').getAttribute('aria-pressed')==='true', c=new THREE.Color(), base=new THREE.Color();
  for(const h of ['cortex_L','cortex_R']){
    const g=mesh[h].geometry, L=g.attributes['_'+atlas], A=g.attributes._ao, C=g.attributes.color, memo={};
    for(let i=0;i<C.count;i++){
      const a=A.getX(i), k=Math.round(L.getX(i));
      if(all&&k){base.copy(memo[k]??=color(atlas==='dk'?k%1000+7:Math.ceil(k/2)*3)); c.copy(base).multiplyScalar(.6+.4*a)}
      else c.copy(DEEP).lerp(TISSUE,a);
      C.setXYZ(i,c.r,c.g,c.b);
    }
    C.needsUpdate=true;
  }
  dirty=true;
}
function seeThrough(on,only){   // only: ghost just this hemisphere
  for(const h of ['cortex_L','cortex_R',...CTX]){
    const m=mesh[h].material, g=on||h===only; m.transparent=g; m.opacity=g?(h.startsWith('c')?.26:.16):1; m.depthWrite=!g; m.needsUpdate=true; mesh[h].renderOrder=g?5:0;
  }
  $('ghost').setAttribute('aria-pressed',!!on); dirty=true;
}

// ---------- selection
const ray=new THREE.Raycaster();
function clearLit(){ if(lit){scene.remove(lit); if(lit.userData.own)lit.geometry.dispose(); lit=null} for(const k in mesh) if(!k.startsWith('cortex')) mesh[k].visible=CTX.includes(k); dot.visible=false }
const litMat=new THREE.MeshStandardMaterial({color:lin(HOT),emissive:lin(HOT),emissiveIntensity:.45,roughness:.5,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
function patch(r){   // the part of the cortex that belongs to region r
  const m=mesh[r.s==='L'?'cortex_L':'cortex_R'], g=m.geometry, a=g.attributes['_'+r.id.slice(0,2)], k=+r.id.slice(3), ix=g.index.array, out=[], is=i=>Math.round(a.getX(i))===k;
  for(let f=0;f<ix.length;f+=3){const n=is(ix[f])+is(ix[f+1])+is(ix[f+2]); if(n>1)out.push(ix[f],ix[f+1],ix[f+2])}
  if(!out.length) for(let f=0;f<ix.length;f+=3) if(is(ix[f])||is(ix[f+1])||is(ix[f+2])) out.push(ix[f],ix[f+1],ix[f+2]);
  const G=new THREE.BufferGeometry(); G.setAttribute('position',g.attributes.position); G.setAttribute('normal',g.attributes.normal); G.setIndex(out);
  const n=V3(0,0,0), N=g.attributes.normal, pts=[]; for(let i=0;i<out.length;i+=3) n.add(V3(N.getX(out[i]),N.getY(out[i]),N.getZ(out[i])));
  const step=Math.max(3,Math.floor(out.length/36)*3); for(let i=0;i<out.length&&pts.length<12;i+=step) pts.push(V3().fromBufferAttribute(g.attributes.position,out[i]));
  return {G,n:n.normalize(),m,pts};
}
function select(id,move=true){
  const r=BY[id]; if(!r)return; sel=id;
  if(id.slice(0,2)!==atlas) setAtlas(id.slice(0,2));
  let tr=rowsEl.querySelector(`[data-id="${id}"]`);
  if(!tr){$('q').value='';$('hemi').value='';draw();tr=rowsEl.querySelector(`[data-id="${id}"]`)}
  rowsEl.querySelectorAll('[aria-selected=true]').forEach(e=>e.setAttribute('aria-selected',false));
  tr.setAttribute('aria-selected',true);
  const L=$('list'); if(getComputedStyle(L).overflowY==='auto'){const a=tr.getBoundingClientRect(),b=L.getBoundingClientRect(); if(a.top<b.top+40||a.bottom>b.bottom) L.scrollTop+=a.top-b.top-b.height/2}
  else if(!move){const a=tr.getBoundingClientRect(); scrollBy({top:a.top-innerHeight*.6})}
  $('nm').textContent=r.n; $('meta').textContent=[SIDE[r.s],'MNI '+r.p.join(', '),size(r)].filter(Boolean).join(' · ');
  $('ol').textContent=r.o.length?(r.id.startsWith('dk')?'Julich-Brain areas within it:':'Falls within:'):'';
  $('over').replaceChildren(...r.o.slice(0,5).filter(o=>BY[o[0]]).map(([o,f])=>{const b=document.createElement('button'); b.textContent=BY[o].n+(r.k==='cortex'?` ${Math.round(f*100)}%`:''); b.title='Show '+BY[o].n; b.onclick=()=>select(o); return b}));
  try{history.replaceState(null,'','#'+id.replace(':','-'))}catch(e){}
  if(!ready)return;
  clearLit();
  if(r.k==='deep'){
    const m=mesh[id.replace(':','_')], outer=CTX.includes(m.name);
    lit=new THREE.Mesh(m.geometry,litMat); if(outer)m.visible=false;
    seeThrough(userGhost||!outer);
    if(move) goto(V3(r.s==='R'?.85:-.85,.28,-.42));
  } else {
    const P=patch(r); lit=new THREE.Mesh(P.G,litMat); lit.userData.own=true;
    const s=r.s==='L'?-1:1, medial=P.n.x*s<-.35, dir=V3(P.n.x,P.n.y*.9,P.n.z);
    if(medial){dir.y*=.5; dir.normalize()} else dir.x+=s*.35;
    if(dir.length()<.15)dir.set(s,.1,0); dir.normalize();
    // is the region buried in a fold when seen from there?
    let seen=0; const eye=CENTER.clone().add(dir.clone().setLength(430));
    for(const p of P.pts){const d=p.clone().sub(eye), l=d.length(); ray.set(eye,d.normalize()); ray.far=l-2.5; if(!ray.intersectObject(P.m).length)seen++}
    ray.far=Infinity;
    seeThrough(userGhost||seen<P.pts.length*.4, medial?(s<0?'cortex_R':'cortex_L'):null);
    if(move) goto(dir);
  }
  scene.add(lit); dot.position.copy(toView(r.p)); dot.visible=true; dirty=true;
}
function pick(e){
  if(!ready)return;
  const b=renderer.domElement.getBoundingClientRect(); ray.setFromCamera({x:(e.clientX-b.left)/b.width*2-1,y:1-(e.clientY-b.top)/b.height*2},camera);
  const S=['cortex_L','cortex_R',...CTX].map(k=>mesh[k]).filter(m=>m.visible&&(!m.material.transparent||userGhost||mesh.cortex_L.material.transparent&&mesh.cortex_R.material.transparent));
  const h=ray.intersectObjects(S)[0]; if(!h)return;
  let id;
  if(h.object.name.startsWith('cortex')){const a=h.object.geometry.attributes['_'+atlas], v=[h.face.a,h.face.b,h.face.c].map(i=>Math.round(a.getX(i))); const k=v[1]===v[2]?v[1]:v[0]; id=k?atlas+':'+k:null}
  else id=h.object.name.replace('_',':');
  if(id&&id.startsWith(atlas)&&BY[id]) select(id,false); else $('meta').textContent='No region in this table covers that spot.';
}
$('tools').addEventListener('click',e=>{const v=e.target.dataset.v; if(v&&ready)goto(VIEW[v])});
$('ghost').onclick=()=>{if(!ready)return; const on=$('ghost').getAttribute('aria-pressed')!=='true'; userGhost=on; seeThrough(on)};
$('tint').onclick=()=>{$('tint').setAttribute('aria-pressed',$('tint').getAttribute('aria-pressed')!=='true'); paint()};
const fromHash=()=>{const h=location.hash.slice(1).replace('-',':'); return BY[h]?h:null};
addEventListener('hashchange',()=>{const h=fromHash(); if(h&&h!==sel)select(h)});

// ---------- start
draw();
(async()=>{
  try{init()}catch(e){fail('This browser could not start WebGL, so the 3D brain can’t be shown. The table still works.');select(fromHash()||'dk:1024');return}
  try{
    const buf=await (await getFile('models/brain.glb')).arrayBuffer();
    const g=await new Promise((ok,no)=>new THREE.GLTFLoader().parse(buf,'',ok,no));
    g.scene.updateMatrixWorld(true); const all=[]; g.scene.traverse(o=>{if(o.isMesh)all.push(o)});
    for(const o of all){
      const cx=o.name.startsWith('cortex');
      if(cx) o.geometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(o.geometry.attributes.position.count*3),3));
      o.material=new THREE.MeshStandardMaterial({color:cx?0xffffff:lin(0x818da1),vertexColors:cx,roughness:.52,metalness:0}); o.visible=cx||CTX.includes(o.name); mesh[o.name]=o; scene.add(o);
    }
    ready=true; paint(); $('load').style.display='none'; select(fromHash()||'dk:1024');
  }catch(e){console.error(e); fail('The 3D model did not load. Reload the page, or update your browser.')}
})();
})().catch(e=>{
  console.error(e);
  document.getElementById('load').textContent='The atlas did not load. If you opened index.html directly, start a local web server instead (see README.md).';
});
