#!/usr/bin/env python3
"""Build the opt-in local QA page. Never include the QA API in release builds."""
import hashlib, json, subprocess
from build import REPO, DIST, build_main, build_offline

def main():
    page = build_main()
    old = "editHistory.start();   // 前回の作業があれば読み込む\nschedule(true);"
    if page.count(old) != 1:
        raise RuntimeError("QA startup anchor changed; update tools/build-qa.py")
    code = (REPO / "tools" / "qa-review-browser.js").read_text(encoding="utf-8")
    # UI is initialized, but not history/autosave or the automatic initial build.
    page = page.replace(old, code)
    DIST.mkdir(exist_ok=True)
    path = DIST / "arbora-qa.html"
    path.write_text(build_offline(page), encoding="utf-8")
    meta = {"revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO, text=True).strip(),
            "workingTreeDirty": bool(subprocess.check_output(["git", "status", "--porcelain"], cwd=REPO, text=True).strip()),
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
    (DIST / "arbora-qa-build.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(path)

if __name__ == "__main__":
    main()
