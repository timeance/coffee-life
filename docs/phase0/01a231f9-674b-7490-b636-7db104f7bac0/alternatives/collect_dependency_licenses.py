"""Read exact locked dependency metadata/licenses, without installing or executing packages.
Output: metadata/dependency_licenses.json and extracted plain LICENSE texts only.
This is a selected-core sample, NOT a transitive compliance certification.
"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
import tomllib
import urllib.request
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "metadata" / "dependency_licenses"

def fetch(url, limit=6_000_000):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "coffee-life-phase0-audit"}), timeout=30) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("bounded read exceeded; no archive extracted")
    return data

def licenses(record, url):
    raw = fetch(url)
    record["archive_url"] = url
    record["archive_sha256"] = hashlib.sha256(raw).hexdigest()
    record["license_files"] = []
    with tarfile.open(fileobj=io.BytesIO(raw), mode="r:gz") as archive:
        for member in archive.getmembers():
            basename = Path(member.name).name.lower()
            if member.isfile() and member.size < 250_000 and (basename.startswith("license") or basename.startswith("copying") or basename == "notice"):
                data = archive.extractfile(member).read()
                filename = re.sub(r"[^a-zA-Z0-9._-]", "_", record["name"] + "-" + record["version"] + "-" + member.name)
                (OUT / filename).write_bytes(data)
                record["license_files"].append({"archive_path": member.name, "local_path": f"metadata/dependency_licenses/{filename}", "sha256": hashlib.sha256(data).hexdigest()})

def run(job):
    ecosystem, name, version, project = job
    record = {"ecosystem": ecosystem, "name": name, "version": version, "candidate": project}
    try:
        if ecosystem == "cargo":
            url = f"https://crates.io/api/v1/crates/{name}/{version}"
            data = json.loads(fetch(url))["version"]
            record.update(metadata_url=url, declared_license=data.get("license"), repository=data.get("repository"), yanked=data.get("yanked"))
            licenses(record, f"https://static.crates.io/crates/{name}/{name}-{version}.crate")
        elif ecosystem == "npm":
            url = f"https://registry.npmjs.org/{quote(name, safe='')}/{version}"
            data = json.loads(fetch(url))
            record.update(metadata_url=url, declared_license=data.get("license"), repository=data.get("repository"), scripts=data.get("scripts", {}))
            # npm manifests provide the publisher's declared SPDX, not a complete source scan.
            record["scope"] = "exact-version publisher metadata only"
        elif ecosystem == "pub":
            url = f"https://pub.dev/api/packages/{name}/versions/{version}"
            data = json.loads(fetch(url))
            record.update(metadata_url=url, repository=data.get("pubspec", {}).get("repository"))
            licenses(record, data["archive_url"])
    except Exception as exc:
        record["error"] = repr(exc)
    print(project, name, version, record.get("declared_license"), "license files", len(record.get("license_files", [])), record.get("error", ""), flush=True)
    return record

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    lock = tomllib.loads((ROOT / "sources/brewlog/Cargo.lock").read_text(encoding="utf-8"))
    names = {"sqlx", "axum", "askama", "image", "reqwest", "webauthn-rs", "webauthn-rs-core"}
    jobs = [("cargo", p["name"], p["version"], "brewlog") for p in lock["package"] if p["name"] in names]
    lock = json.loads((ROOT / "sources/open-beans/package-lock.json").read_text(encoding="utf-8"))
    for name in ["react", "react-router", "drizzle-orm", "@cloudflare/vite-plugin", "wrangler"]:
        jobs.append(("npm", name, lock["packages"][f"node_modules/{name}"]["version"], "open-beans"))
    lock = (ROOT / "sources/beanconqueror/pnpm-lock.yaml").read_text(encoding="utf-8")
    for name in ["@angular/core", "@ionic/angular", "@capacitor/core", "@capgo/capacitor-llm", "@pantrist/capacitor-plugin-ml-kit-text-recognition", "@zip.js/zip.js"]:
        pattern = rf"^      ['\"]?{re.escape(name)}['\"]?:\n        specifier: [^\n]*\n        version: ([^\n(]+)"
        match = re.search(pattern, lock, re.M)
        if not match:
            raise ValueError(f"Exact importer version not found: {name}")
        jobs.append(("npm", name, match.group(1).strip("'\""), "beanconqueror"))
    lock = (ROOT / "sources/timer-coffee/pubspec.lock").read_text(encoding="utf-8")
    for name in ["drift", "supabase_flutter", "sqlite3_flutter_libs", "image"]:
        block = re.search(rf"^  {name}:\n(.*?)(?=^  [a-zA-Z_][\w]*:|\Z)", lock, re.M | re.S).group(1)
        version = re.search(r'^    version: ["\']?([^"\'\n]+)', block, re.M).group(1)
        jobs.append(("pub", name, version, "timer-coffee"))
    with ThreadPoolExecutor(max_workers=4) as pool:
        records = list(pool.map(run, jobs))
    (ROOT / "metadata/dependency_licenses.json").write_text(json.dumps({"scope": "Selected core direct/transitive dependencies only; no runtime tests or complete SBOM", "records": records}, ensure_ascii=False, indent=2), encoding="utf-8")

if __name__ == "__main__":
    main()
