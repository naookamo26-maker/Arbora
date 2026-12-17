"""ビルド済み単体版から、形状確認用のプレビューを作る。"""
from pathlib import Path
dist = Path(__file__).resolve().parents[1] / 'dist'
out = dist / 'mobile'
out.mkdir(exist_ok=True)
full = (dist / 'arbora-offline.html').read_text()
light = full.replace('leaves: true, textures: true', 'leaves: false, textures: false').replace(
    'Math.min(devicePixelRatio, 2)', '1').replace(
    'Math.min(4096, renderer.capabilities.maxTextureSize)', 'Math.min(1024, renderer.capabilities.maxTextureSize)')
init = 'Object.assign(P, speciesDefaults(P.species));'
light = light.replace(init, init + " P.species='ケヤキ'; Object.assign(P,speciesDefaults(P.species)); P.age=36;", 1)
buttons = """
<nav id="views" style="position:fixed;bottom:68px;left:50%;transform:translateX(-50%);display:flex;gap:6px;z-index:9">
<button>根元</button><button>幹</button><button>分岐</button><button>全体</button><button>真上</button></nav>
<style>#views button{white-space:nowrap;background:#14382ee8;color:white;border-radius:20px;padding:10px 10px;border:0}</style>
"""
light = light.replace('<body>', '<body>'+buttons,1)
frame = 'camera.position.set(d * 0.55, top * 0.35, d * 0.85);'
assert frame in light
light = light.replace(frame, frame+"""
    const target=controls.target.clone();
    const direction=camera.position.clone().sub(target).normalize();
    const half=Math.tan(camera.fov*Math.PI/360);
    const right=new THREE.Vector3(direction.z,0,-direction.x).normalize();
    const up=new THREE.Vector3().crossVectors(direction,right), v=new THREE.Vector3();
    let distance=d;
    for(let i=0;i<tree.n;i++){
      v.set(tree.px[i],tree.py[i],tree.pz[i]).sub(target);
      const margin=tree.rad[i]+(P.leaves?P.leafSize:0);
      const extent=Math.max((Math.abs(v.dot(right))+margin)/camera.aspect,Math.abs(v.dot(up))+margin);
      distance=Math.max(distance,v.dot(direction)+extent/(half*0.87));
    }
    controls.maxDistance=Math.max(120,distance*1.2);
    const whole=target.clone().addScaledVector(direction,distance);
    const views=document.querySelectorAll('#views button');
    let fork=0;
    for(let j=0;j>=0;j=tree.cont[j]){
      if(tree.kids[j].some(k=>k!==tree.cont[j] && tree.rad[k]>tree.rad[0]*0.3)){fork=j;break;}
    }
    const R=tree.rad[0];
    function focus(j,dy,distance){
      controls.target.set(tree.px[j],tree.py[j]+dy*R,tree.pz[j]);
      camera.position.copy(controls.target).add(new THREE.Vector3(0.38, j?0.04:0.22, 1).multiplyScalar(distance*R));
      controls.update();
    }
    views[0].onclick=()=>focus(0,2,Math.max(10,15/camera.aspect));
    views[1].onclick=()=>focus(0,Math.max(2,tree.py[fork]*0.55/R),Math.max(14,tree.py[fork]*2.45/R,18/camera.aspect));
    views[2].onclick=()=>focus(fork,2.3,Math.max(10,8/camera.aspect));
    views[3].onclick=()=>{camera.position.copy(whole);controls.target.copy(target);controls.update();};
    views[4].onclick=()=>{
      const altitude=top+(tree.width*0.56+0.5)/(half*Math.min(camera.aspect,1));
      controls.maxDistance=Math.max(controls.maxDistance,altitude);
      controls.target.set(0,top*0.6,0);
      camera.position.set(0,altitude,0.001);
      controls.update();
    };
    if(!views[0].dataset.ready){views[0].dataset.ready='1';views[location.hash==='#top'?4:location.hash==='#whole'?3:location.hash==='#fork'?2:location.hash==='#trunk'?1:0].click();}else views[location.hash==='#top'?4:3].click();
""",1)
(out/'light.html').write_text(light)
canopy=light.replace("leaves: false, textures: false", "leaves: true, textures: false")
(out/'canopy.html').write_text(canopy)
for page,species in [('sakura','サクラ'),('matsu','マツ')]:
    specimen=canopy.replace('P.age=36;',f"P.species='{species}'; Object.assign(P,speciesDefaults(P.species)); P.textures=true;").replace(
        "location.hash==='#whole'?3:", "location.hash==='#whole'||!location.hash?3:")
    if species=='マツ':
        specimen=specimen.replace('P.textures=true;', "P.textures=true; const previewSeed=Number(new URLSearchParams(location.search).get('seed')); if(Number.isInteger(previewSeed) && previewSeed>=1 && previewSeed<=9999) P.seed=previewSeed;")
    if species=='サクラ':
        specimen=specimen.replace('P.textures=true;', "P.textures=true; P.blossom=location.hash==='#bloom';").replace(
            "location.hash==='#whole'||!location.hash", "location.hash==='#whole'||location.hash==='#bloom'||!location.hash")
    if species in ('マツ','サクラ'):
        specimen=specimen.replace("P.textures=true;", "P.textures=true; P.leaves=!['#wood','#scar'].includes(location.hash);").replace(
            "location.hash==='#trunk'?1:", "['#wood','#trunk'].includes(location.hash)?1:")
    specimen=specimen.replace("    if(!views[0].dataset.ready)", """    if(location.hash==='#scar'){
      const data=trunk.geometry.userData;
      const marks=[...(data.snagViews||[]),...(data.scarViews||[])];
      let index=0;
      views[2].textContent='傷跡';
      views[2].onclick=()=>{
        if(!marks.length){views[1].click();return;}
        const a=marks[index++%marks.length];
        controls.target.copy(a.center);
        camera.position.copy(a.center).addScaledVector(a.outward,Math.max(1.25,7*a.size/camera.aspect));
        controls.update();
      };
      views[2].click();
      return;
    }
    if(!views[0].dataset.ready)""",1)
    (out/f'{page}.html').write_text(specimen)
(out/'full.html').write_text(full)
# 白い素材と中立色の背景で表面を確認。通常版のライティングは変更しない。
clay = light.replace('P.age=36;', '''P.age=36; P.windOn=false;
P.person=false; P.barkColor='#eeeae1'; P.envLight=0.3; P.hdriBg=false;
P.rootExpose=0.54;''').replace('setHDRI(P.hdri);\nschedule(true);','''
sky.visible=false;
scene.background=new THREE.Color(0x383d41);
ground.material=new THREE.MeshStandardMaterial({color:0x595d60,roughness:1});
person.visible=false;
hemi.color.set(0xe5efff); hemi.groundColor.set(0xcaad98); hemi.intensity=0.68;
sun.intensity=1.95;
SUN_DIR.set(1,0.68,0.13).normalize();
sun.shadow.normalBias=0.008;
barkMat.shadowSide=THREE.BackSide;
schedule(true);''').replace('Math.max(10,15/camera.aspect)','Math.max(12,21/camera.aspect)')
assert 'scene.background=new THREE.Color(0x383d41)' in clay
(out/'clay.html').write_text(clay)
# 樹皮と折れ跡を見比べる。生成設定は通常版と独立。
top_view=clay[clay.index('views[4].onclick='):clay.index('    if(!views[0].dataset.ready)')]
wood=clay.replace("P.barkColor='#eeeae1';", "P.textures=true; P.breakage=true;").replace(
    '<button>真上</button>', '<button>折れ跡</button>').replace(
    top_view, """views[4].disabled=!tree.broken.size;
    views[4].style.opacity=tree.broken.size?1:0.45;
    let cursor=0;
    const cuts=[...tree.broken.keys()].sort((a,b)=>tree.broken.get(b).year-tree.broken.get(a).year);
    views[4].onclick=()=>{
      const j=cuts[cursor++%cuts.length];
      if(j===undefined) return;
      const q=tree.par[j], tip=new THREE.Vector3(tree.px[j],tree.py[j],tree.pz[j]);
      const axis=tip.clone().sub(new THREE.Vector3(tree.px[q],tree.py[q],tree.pz[q])).normalize();
      const side=new THREE.Vector3(-axis.z,0,axis.x).normalize();
      controls.target.copy(tip).addScaledVector(axis,-tree.rad[j]*0.75);
      camera.position.copy(controls.target).addScaledVector(axis.addScaledVector(side,0.72).normalize(),tree.rad[j]*7/Math.min(camera.aspect,1));
      controls.update();
    };
""").replace("location.hash==='#top'", "location.hash==='#cut' && tree.broken.size").replace(
    "Math.max(2,tree.py[fork]*0.55/R),Math.max(14,tree.py[fork]*2.45/R,18/camera.aspect)", "Math.max(3,tree.py[fork]*0.5/R),6/camera.aspect")
wood=wood.replace('hemi.intensity=0.68','hemi.intensity=1.35')
(out/'wood.html').write_text(wood)
rock = clay.replace('P.rootExpose=0.54;', '''Object.assign(P,speciesDefaults('マツ'),{
  species:'マツ',age:22,seed:7,knobby:1.55,rootSurface:'rock',rootCount:5,rootDownMul:0,
  rootExpose:0.48,rootThick:1.15,rockH:1.75,rockW:1.45,trunkThick:1.75,
  barkColor:'#eeeae1',upright:0.2,leader:0.33,open:0.94,rootRise:1.6,
  trunkCurveRest:[0,1,2,3,4,5,7,10,13].map(y=>[0,y,0]),
  trunkCurve:[[0,0,0],[0.18,0.8,0.05],[0.84,1.55,0.13],[0.96,2.2,0.22],
    [0.4,2.85,0.16],[-0.48,3.25,0.1],[-1.55,4.1,0],[-3.25,5.6,-0.15],[-4.8,6.45,0]]
});''').replace('focus(0,2,Math.max(12,21/camera.aspect))','focus(0,0,Math.max(6,7/camera.aspect)/R)')
(out/'rock.html').write_text(rock)
(out/'index.html').write_text("""<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Arbora | 造形研究</title>
<style>
body{background:#efede6;color:#203c31;margin:5vh auto;padding:0 22px;max-width:560px;font:15px/1.65 system-ui}
h1{font:44px Georgia;margin:0}p{margin:10px 0 20px}a{display:block;color:inherit;text-decoration:none}
section{display:grid;grid-template-columns:1fr 1fr;gap:12px}img{display:block;width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:12px;margin-bottom:8px;background:#373c40}
b{font-weight:600}footer a{background:#234438;color:white;border-radius:12px;text-align:center;padding:12px;margin:12px 0}footer{margin-top:22px}small{color:#53665d}
</style><h1>Arbora</h1><p>白いクレイで、幹から根までの流れを観察する。</p>
<section><a href="clay.html?v=40"><img src="keyaki.jpg" alt="ケヤキの根張り"><b>地際の根張り ↗</b><br><small>樹齢36年・成長による隆起</small></a>
<a href="clay.html?v=40#fork"><img src="fork.jpg" alt="ケヤキの分岐"><b>主枝の分岐 ↗</b><br><small>樹齢36年・分岐の曲面</small></a></section>
<footer><a href="sakura.html?v=40#bloom">開花したサクラを見る</a><a href="sakura.html?v=40">サクラを見る</a><a href="matsu.html?v=40">マツを見る</a><a href="wood.html?v=40#trunk">樹皮と折れ跡を見る</a><a href="canopy.html?v=40#top">葉を真上から見る</a><a href="light.html?v=40#whole">軽量版で調整する</a><a href="full.html?v=40">通常版で葉・樹皮・風を見る</a></footer>
<small>ドラッグで回転、2本指で拡大できます。3D表示にはWebGL 2が必要です。</small></html>""")
