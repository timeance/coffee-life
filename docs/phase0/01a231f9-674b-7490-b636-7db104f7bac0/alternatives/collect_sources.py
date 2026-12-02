"""Read-only public-source acquisition. No install/build/app execution; all output beside this file.
Run: python collect_sources.py [--clone]
Existing repos are only inspected, never reset/fetched/overwritten.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parent
REPOS = {
    "brewlog": "jnsgruk/brewlog",
    "beanconqueror": "graphefruit/Beanconqueror",
    "timer-coffee": "antonkarliner/timer-coffee",
    "open-beans": "thkleinert/open-beans",
}

def api(url):
    request = urllib.request.Request(url, headers={"User-Agent": "coffee-life-phase0-audit", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(request, timeout=45) as response:
        return json.load(response)

def git(args, cwd=None):
    process = subprocess.run(["git", *args], cwd=cwd, text=True, encoding="utf-8", errors="replace", capture_output=True,
                             env={**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "Never"})
    return {"argv": ["git", *args], "exit_code": process.returncode, "stdout": process.stdout, "stderr": process.stderr}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--clone", action="store_true")
    parser.add_argument("--snapshot", action="store_true", help="Use saved GitHub connector metadata (avoids public API rate limit)")
    options = parser.parse_args()
    evidence = ROOT / "metadata"
    evidence.mkdir(exist_ok=True)
    for name, full in REPOS.items():
        record = {"observed_utc": dt.datetime.now(dt.timezone.utc).isoformat(), "requested_repo": full}
        try:
            if options.snapshot:
                saved = json.loads((evidence / f"{name}-connector.json").read_text(encoding="utf-8"))
                repository, branch, tree = saved["repository"], saved["branch"], saved["tree"]
            else:
                repository = api(f"https://api.github.com/repos/{full}")
                branch = api(f"https://api.github.com/repos/{full}/branches/{repository['default_branch']}")
                tree = api(f"https://api.github.com/repos/{full}/git/trees/{branch['commit']['sha']}?recursive=1")
            sha = branch["commit"]["sha"]
            record.update(repository=repository, branch=branch, sha=sha, tree=tree)
            print(name, repository["full_name"], repository["default_branch"], sha, "files", len(tree["tree"]), "truncated", tree["truncated"], flush=True)
            if options.clone:
                location = ROOT / "sources" / name
                location.parent.mkdir(exist_ok=True)
                if not location.exists():
                    # Do not execute hooks on checkout. No recursive submodules, no dependency scripts.
                    clone = git(["-c", "core.hooksPath=NUL", "clone", "--depth=1", "--filter=blob:none", "--no-checkout", "--single-branch", "--branch", repository["default_branch"], repository["clone_url"], str(location)])
                    record["clone"] = clone
                    if clone["exit_code"]:
                        raise RuntimeError(f"Clone indeterminate; inspect before retry: {clone}")
                    # Large media excluded; tracked code/config/license remain available via git show.
                    if name == "timer-coffee":
                        paths = ["/*", "!/*/", "/lib/", "/test/", "/assets/recipes/", "/.github/"]
                    elif name == "beanconqueror":
                        paths = ["/*", "!/*/", "/src/", "/hooks/", "/scripts/", "/.github/"]
                    else:
                        paths = ["/*"]
                    sparse = git(["-c", "core.hooksPath=NUL", "sparse-checkout", "set", "--no-cone", *paths], location)
                    checkout = git(["-c", "core.hooksPath=NUL", "checkout", "--detach", sha], location)
                    record.update(sparse=sparse, checkout=checkout)
                    if sparse["exit_code"] or checkout["exit_code"]:
                        raise RuntimeError("Sparse checkout failed; inspect recorded state")
                checks = [
                    ["rev-parse", "--show-toplevel"], ["rev-parse", "HEAD"], ["status", "--short", "--branch"],
                    ["remote", "-v"], ["config", "--show-origin", "--get-regexp", r"^(core\.(hooksPath|sshCommand)|remote\..*\.(url|pushurl)|submodule\..*\.(url|update))$"],
                    ["ls-tree", "-r", "HEAD"], ["show", "HEAD:.gitmodules"],
                ]
                record["checks"] = [git(args, location) for args in checks]
                head = record["checks"][1]["stdout"].strip()
                record["api_head_matches_local"] = head == sha
                print(name, "checkout", head, "matches API", head == sha, flush=True)
        except Exception as exc:
            record["error"] = repr(exc)
            print(name, "ERROR", repr(exc), flush=True)
        (evidence / f"{name}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")

if __name__ == "__main__":
    main()
