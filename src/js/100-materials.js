const barkMat = jointPatch(windPatch(new THREE.MeshStandardMaterial({ color: P.barkColor, roughness: 0.9 }), false));
const leafMat = windPatch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), true, true);
const MAT = { key: '' };
// 樹皮は大きい（1024px）ので別スレッド（Worker）で作り、できたら貼り替える。その間も操作は止まらない
function barkCanvases({C,N,O,R}){
  return {map:BARK2.toCanvas(C,R),normal:BARK2.toCanvas(N,R),orm:BARK2.toCanvas(O,R)};
}
const bark2Worker = (() => {
  try {
    const src = `const B = (${BARK2_FACTORY.toString()})(); onmessage = e => { const r = B.build(e.data.name, e.data.R); postMessage({ name: e.data.name, C: r.C, N: r.N, O: r.O, R: r.R }, [r.C.buffer, r.N.buffer, r.O.buffer]); };`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = e => { const d = e.data; bark2Cache[d.name] = barkCanvases(d); delete bark2Pending[d.name]; if (bark2Name() === d.name) { MAT.key = ''; applyTextures(); } };
    w.onerror = () => { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); };
    return w;
  } catch (e) { return null; }
})();
let bark2Fail = false; const bark2Pending = {};
function bark2Get(nm){
  if (bark2Cache[nm]) return bark2Cache[nm];
  if (bark2Worker && !bark2Fail) {
    if (!bark2Pending[nm]) {
      bark2Pending[nm] = 1; bark2Worker.postMessage({ name: nm, R: 1024 });
      // 埋め込み表示などで Worker が黙って止められている場合に備え、返事がなければこのスレッドで作る
      setTimeout(() => { if (bark2Pending[nm] && !bark2Cache[nm]) { bark2Fail = true; for (const k in bark2Pending) delete bark2Pending[k]; MAT.key = ''; applyTextures(); } }, 15000);
    }
    return null;
  }
  const r = BARK2.build(nm, 1024);
  return (bark2Cache[nm] = barkCanvases(r));
}
const bark2Cache = {};
const bark2Name = () => BARK2_OF[P.species];
function barkTint(){
  return new THREE.Color(barkMat.map ? P.barkTintColor : P.barkColor);
}
function applyTextures(){
  const blooming=P.species==='サクラ' && P.blossom;
  U.uBloom.value=blooming ? 1 : 0;
  const photo = !blooming && photoLeafOn(SPECIES[P.species]);
  const key = [P.textures, P.species, blooming, photo, !!LEAFTEX.tex].join('|');
  if (key === MAT.key) { barkMat.color.copy(barkTint()); return; }
  MAT.key = key;
  for (const [mat, kind, rough, ns] of [[barkMat, 'bark', 0.9, 1], [leafMat, 'leaf', 0.7, 0.5]]) {
    for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (mat[k]) { if (!LEAFTEX.tex || !Object.values(LEAFTEX.tex).includes(mat[k])) mat[k].dispose(); mat[k] = null; }
    mat.roughness = rough;
    if(kind==='leaf' && blooming){
      mat.map=blossomMap();
      mat.needsUpdate=true;
      continue;
    }
    if (P.textures && kind === 'bark' && bark2Name()) {
      // 樹種ごとの専用の樹皮（1024px、実寸に合わせて貼る）。一度作った樹種は使い回す
      const B = bark2Get(bark2Name());
      if (B) {
        const tex = (cv, srgb) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
        mat.map = tex(B.map, true); mat.normalMap = tex(B.normal); mat.normalScale.set(1, 1);
        const orm = tex(B.orm); mat.roughnessMap = orm; mat.roughness = 1; mat.aoMap = orm;
      }
    } else if (kind === 'leaf' && photo) {
      // 写真の葉：明暗（色は「葉の色」と1枚ごとの色ムラで決める）・法線・粗さを写真素材から使う
      const T = photoLeafTex();
      if (T) { mat.map = T.map; mat.normalMap = T.normal; mat.normalScale.set(0.8, 0.8); mat.roughnessMap = T.rough; mat.roughness = 1; }
    } else if (P.textures) {
      // 写真を使わない葉の中肋と側脈。針葉は繊維を長手方向に走らせる。
      const S=SPECIES[P.species], cv=document.createElement('canvas');
      cv.width=cv.height=128;
      const ctx=cv.getContext('2d'), pixels=ctx.createImageData(128,128);
      for(let i=0;i<128*128;i++){
        const u=Math.abs((i%128)/127-0.5), v=(i>>7)/127;
        const vein=Math.pow(Math.max(0,Math.cos(2*Math.PI*(v-0.55*u)*(S.veins||8))),8);
        const g=S.needle||S.kind==='conifer' ? 224+19*Math.cos(32*u) : 212+14*v+vein*14+26*Math.exp(-u*90);
        pixels.data.set([g,g,g,255],4*i);
      }
      ctx.putImageData(pixels,0,0);
      mat.map=new THREE.CanvasTexture(cv); mat.map.colorSpace=THREE.SRGBColorSpace;
    }
    mat.needsUpdate = true;
  }
  barkMat.color.copy(barkTint());
  shadowDirty = true;
}
// 表示の切り替え（環境 → 表示）。ワイヤーフレームでは木・人・岩・簡易表示を線で描き、影は出さない。
// 地面と空はそのまま残す。影を切るとライトの影の数が変わるので、three.js がマテリアルを作り直す（初回だけ少し止まる）
function applyShading(){
  sun.castShadow = P.shadows && P.shading !== 'wire';
  shadowDirty = true;
}
// 木は作り直すたびに新しいメッシュになるので、描く直前に線の表示をそろえる
function syncWireframe(){
  const wire = P.shading === 'wire';
  scene.traverse(o => {
    const m = o.isMesh && o !== ground && o.material;
    if (m && m.isMeshStandardMaterial && m.wireframe !== wire) m.wireframe = wire;
  });
}
const depthMat = (leaf) => windPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: leaf ? THREE.DoubleSide : THREE.FrontSide }), leaf);
