/* ---------- glb書き出し（zipに包んで保存） ---------- */
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function zipOne(name, data){
  let crc = 0xFFFFFFFF; for (let i = 0; i < data.length; i++) crc = CRC[(crc ^ data[i]) & 255] ^ (crc >>> 8); crc = (crc ^ 0xFFFFFFFF) >>> 0;
  const nm = new TextEncoder().encode(name), L = 30 + nm.length, C = 46 + nm.length;
  const out = new Uint8Array(L + data.length + C + 22), v = new DataView(out.buffer);
  v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(8, 0, true); v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true); v.setUint16(26, nm.length, true);
  out.set(nm, 30); out.set(data, L);
  let o = L + data.length;
  v.setUint32(o, 0x02014b50, true); v.setUint16(o+4, 20, true); v.setUint16(o+6, 20, true); v.setUint32(o+16, crc, true); v.setUint32(o+20, data.length, true); v.setUint32(o+24, data.length, true); v.setUint16(o+28, nm.length, true); v.setUint32(o+42, 0, true);
  out.set(nm, o + 46); o += C;
  v.setUint32(o, 0x06054b50, true); v.setUint16(o+8, 1, true); v.setUint16(o+10, 1, true); v.setUint32(o+12, C, true); v.setUint32(o+16, L + data.length, true);
  return out;
}
function woodPart(source, from, to){
  const result=new THREE.BufferGeometry(), remap=new Int32Array(source.attributes.position.count).fill(-1);
  const indices=source.index.array.slice(from,to);
  let count=0;
  for(let i=0;i<indices.length;i++){
    const old=indices[i];
    if(remap[old]<0) remap[old]=count++;
    indices[i]=remap[old];
  }
  for(const [key,attr] of Object.entries(source.attributes)){
    const size=attr.itemSize, data=new attr.array.constructor(count*size);
    for(let i=0;i<remap.length;i++) if(remap[i]>=0){
      for(let j=0;j<size;j++) data[remap[i]*size+j]=attr.array[i*size+j];
    }
    result.setAttribute(key,new THREE.BufferAttribute(data,size,attr.normalized));
  }
  result.setIndex(new THREE.BufferAttribute(indices,1));
  return result;
}

function exportScene(){
  const g = new THREE.Group();
  // 風の骨（幹と主枝）を skin として書き出す。骨は静止した姿勢で作り直す（画面で揺れている骨は使わない）
  const sk = P.exportBones && tree && tree.rig ? windSkeletonOf(tree.rig) : null;
  if (sk) g.add(sk.root);
  const asMesh = (geo, mat) => { if (!sk) return new THREE.Mesh(geo, mat); const m = new THREE.SkinnedMesh(geo, mat); m.bind(sk.skeleton, new THREE.Matrix4()); return m; };
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', trunk.geometry.attributes.position); bg.setAttribute('normal', trunk.geometry.attributes.normal); bg.setAttribute('uv', trunk.geometry.attributes.uv); bg.setIndex(trunk.geometry.index);
  // 骨は48本以下なので、骨の番号と重みは1バイトずつで書き出す（ファイルを小さく）
  if (sk) { const a = trunk.geometry.attributes.skinIndex, w = trunk.geometry.attributes.skinWeight;
    bg.setAttribute('skinIndex', new THREE.BufferAttribute(Uint8Array.from(a.array), 4));
    bg.setAttribute('skinWeight', new THREE.BufferAttribute(Uint8Array.from(w.array, v => Math.round(v * 255)), 4, true)); }
  // 書き出しでは、付け根の暗さと自己遮蔽を頂点色に焼き込む（ゲームエンジン側でも同じ陰影になる）
  { const tc = trunk.geometry.attributes.color, ta = trunk.geometry.attributes.aAO, vc = new Float32Array(tc.count * 3);
    for (let i = 0; i < tc.count; i++) { const k = 0.35 + 0.65 * (ta ? ta.getX(i) : 1); vc[i*3] = tc.getX(i) * k; vc[i*3+1] = tc.getY(i) * k; vc[i*3+2] = tc.getZ(i) * k; }
    bg.setAttribute('color', new THREE.Float32BufferAttribute(vc, 3)); }
  const copyMaps = (src, dst) => { for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (src[k]) dst[k] = src[k]; dst.roughness = src.roughness; if (src.normalMap) dst.normalScale.copy(src.normalScale); return dst; };
  // 本体だけを選択できるよう、細枝と頂点配列も分離する。
  const split = trunk.geometry.userData.junctions?.start ?? 0;
  const woodMat = copyMaps(barkMat, new THREE.MeshStandardMaterial({ color: barkMat.color, roughness: 0.9, vertexColors: true }));
  for (const [name,from,to] of [['trunk_main_roots',split,bg.index.count], ['branches',0,split]]) {
    if (from===to) continue;
    const mesh = asMesh(woodPart(bg,from,to),woodMat);
    mesh.name=name;
    g.add(mesh);
  }
  if (leaves) {
    const src = leafGeo.index ? leafGeo.toNonIndexed() : leafGeo, sp = src.attributes.position, sn = src.attributes.normal, vc = sp.count;
    const pos = new Float32Array(vc * leaves.count * 3), nor = new Float32Array(pos.length), col = new Float32Array(pos.length), uvA = new Float32Array(vc * leaves.count * 2), su = src.attributes.uv;
    const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), c = new THREE.Color();
    const lsk = leaves.geometry.attributes.aSk, skI = sk ? new Uint8Array(vc * leaves.count * 4) : null, skW = sk ? new Uint8Array(vc * leaves.count * 4) : null;
    const la = leaves.geometry.attributes.aAO, cn = leaves.geometry.attributes.aAO, cw = new THREE.Vector3();
    for (let i = 0; i < leaves.count; i++) {
      leaves.getMatrixAt(i, m); nm.getNormalMatrix(m); leaves.getColorAt(i, c);
      for (let j = 0; j < vc; j++) {
        const o = (i * vc + j) * 3;
        v.fromBufferAttribute(sp, j).applyMatrix4(m); pos[o] = v.x; pos[o+1] = v.y; pos[o+2] = v.z;
        v.fromBufferAttribute(sn, j).applyMatrix3(nm).normalize();
        // 房の法線を混ぜて書き出す（ゲームエンジンでも房が塊として光る）
        if (cn && cn.itemSize === 4) { v.lerp(cw.set(cn.getY(i), cn.getZ(i), cn.getW(i)), P.clump).normalize(); }
        nor[o] = v.x; nor[o+1] = v.y; nor[o+2] = v.z;
        { const k = 0.35 + 0.65 * (la ? la.getX(i) : 1); const tint=src.attributes.color;
          col[o] = c.r * k * (tint?.getX(j) ?? 1);
          col[o+1] = c.g * k * (tint?.getY(j) ?? 1);
          col[o+2] = c.b * k * (tint?.getZ(j) ?? 1); }
        if (sk) { skI[(i * vc + j) * 4] = lsk.getX(i); skW[(i * vc + j) * 4] = 255; }   // 葉は付く枝の骨1本に乗る
        if (su) { uvA[(i * vc + j) * 2] = su.getX(j); uvA[(i * vc + j) * 2 + 1] = su.getY(j); }
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); lg.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); lg.setAttribute('color', new THREE.BufferAttribute(col, 3)); lg.setAttribute('uv', new THREE.BufferAttribute(uvA, 2));
    if (sk) { lg.setAttribute('skinIndex', new THREE.BufferAttribute(skI, 4)); lg.setAttribute('skinWeight', new THREE.BufferAttribute(skW, 4, true)); }
    const lm = asMesh(lg, copyMaps(leafMat, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 }))); lm.name = 'leaves'; g.add(lm);
  }
  return new Promise((ok, ng) => new GLTFExporter().parse(g, ok, ng, { binary: true }));
}
const exportBtn = $('export');
(async () => {
  try {
    // claude.ai 上では保存の確認を出して保存する。単体HTMLとして開いたとき（window.claude がない）は、ブラウザの通常のダウンロードで保存する
    let dl = null;
    if (window.claude) { try { dl = await window.claude.use('downloads'); } catch { dl = null; } }
    const local = !window.claude;
    if (local) dl = { save: async ({ filename, data }) => { const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return { status: 'saved' }; } };
    if (!dl) { $('msg').textContent = 'glbの書き出しは、claude.ai上でこのページを開いたときに使えます。'; return; }
    exportBtn.hidden = false; exportBtn.disabled = false;
    exportBtn.onclick = async () => {
      exportBtn.disabled = true; $('msg').textContent = '書き出し中…';
      try {
        const buf = await exportScene();
        const name = `tree_${P.seed}.glb`;
        if (local) { await dl.save({ filename: name, data: new Blob([buf], { type: 'model/gltf-binary' }) }); $('msg').textContent = `${name} を保存しました。`; return; }
        const r = await dl.save({ filename: `tree_${P.seed}.zip`, data: zipOne(name, new Uint8Array(buf)) });
        $('msg').textContent = r.status === 'saved' ? `zipを保存しました（中身は ${name}）。` : '';
      } catch (e) {
        $('msg').textContent = e && e.code === 'declined' ? '保存を取りやめました。' : '書き出しに失敗しました：' + (e && (e.message || e.code) || e);
      } finally { exportBtn.disabled = false; }
    };
  } catch { $('msg').textContent = 'glbの書き出しはこの表示では使えません。'; }
})();

