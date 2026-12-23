#!/usr/bin/env python3
"""Build the opt-in local QA page. Never include the QA API in release builds."""
import hashlib, json, subprocess
from build import REPO, DIST, build_main, build_offline

def instrument(page):
    """Patch only the offline QA bundle. Both worker and fallback must match."""
    def inject(anchor, replacement, count=2):
        nonlocal page
        if page.count(anchor) != count:
            raise RuntimeError(f"QA provenance anchor drift: {anchor}")
        page = page.replace(anchor, replacement)

    # Carry integer ownership through compaction, never average IDs at junctions.
    inject("let trunkGrid;", "let trunkGrid; const qaTags=[], qaRoots=[];")
    inject("nor.push(qx, qy, qz);", "nor.push(qx, qy, qz); qaTags.push(s+1,i);")
    inject("appendRoots(T, p, FL0, { joins,", "appendRoots(T, p, FL0, { qaTags, qaRoots, joins,")
    inject("A.pos.push(px, py, pz);", "A.pos.push(px, py, pz); A.qaTags.push(-rt.id-1,i);")
    inject("const S1=seg+1, base=A.pos.length/3-(ring ? S1 : 0);",
           "A.qaRoots.push({id:rt.id,parent:rt.parent,depth:rt.depth,main:!!rt.y0,segments:seg});"
           "const S1=seg+1, base=A.pos.length/3-(ring ? S1 : 0);")
    inject("channels.push([skI,4],[skW,4]);",
           "qaTags.qa=true; channels.push([qaTags,2],[skI,4],[skW,4]);")
    inject("if(size===4) continue;",
           "if(attr.qa){const x=attr[2*a]; attr.push(x===attr[2*b]?x:0,-1);continue;} if(size===4) continue;")
    inject("if(barkGrade) g.userData.barkGrade=",
           "if(qaTags.length!==pos.length/3*2) throw Error('QA tag count');"
           "g.userData.qaTags=Int32Array.from(qaTags);g.userData.qaRoots=qaRoots;"
           "if(barkGrade) g.userData.barkGrade=")
    inject("mesh.userData = { cid, unit:", "mesh.userData = { qaNodes:Int32Array.from(order,i=>pack.node[i]), cid, unit:", 1)
    # Separate foliage from supporting stems at the fixed QA LOD.
    inject("if (L < 4) for (const [a, b, r]", "const qaEnd=S.pos.length/3; if (L < 4) for (const [a, b, r]", 1)
    inject("lods.push({ start, count:", "lods.push({ start, qaEnd, count:", 1)
    inject("if(L<4) addStem(S,V3(),fork,", "const qaEnd=S.pos.length/3; if(L<4) addStem(S,V3(),fork,", 1)
    inject("lods.push({start,count:S.pos.length/3-start});",
           "lods.push({start,qaEnd:typeof qaEnd==='number'?qaEnd:S.pos.length/3,count:S.pos.length/3-start});")
    return page


def main():
    page = build_main()
    old = "editHistory.start();   // 前回の作業があれば読み込む\nschedule(true);"
    if page.count(old) != 1:
        raise RuntimeError("QA startup anchor changed; update tools/build-qa.py")
    code = (REPO / "tools" / "qa-review-browser.js").read_text(encoding="utf-8")
    inspect = (REPO / "tools" / "qa-inspect.js").read_text(encoding="utf-8")
    code = code.replace("/* QA_METERS */", inspect)
    # UI is initialized, but not history/autosave or the automatic initial build.
    page = page.replace(old, code)
    DIST.mkdir(exist_ok=True)
    path = DIST / "arbora-qa.html"
    path.write_text(instrument(build_offline(page)), encoding="utf-8")
    meta = {"revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO, text=True).strip(),
            "workingTreeDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=REPO, text=True).strip()),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    (DIST / "arbora-qa-build.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(path)

if __name__ == "__main__":
    main()
