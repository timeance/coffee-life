"""Phase 0 evidence collection; no application behavior changes."""
import collections, hashlib, io, json, os, pathlib, subprocess, tarfile

root = pathlib.Path(__file__).resolve().parent
repo = root / 'roastbook'
def git(*args):
    return subprocess.check_output(['git', '-c', 'core.autocrlf=false', '-C', str(repo), *args])
before = git('status', '--porcelain').decode()
if git('diff', '--name-only').strip():
    raise SystemExit('Refusing normalization of a checkout with content differences')
changed = []
verified = []
archive = tarfile.open(fileobj=io.BytesIO(git('archive','HEAD')), mode='r:')
for member in archive:
    if not member.isfile():
        continue
    name = member.name
    path = repo / name
    if not path.is_file() or path.is_symlink():
        continue
    data = path.read_bytes()
    canonical = archive.extractfile(member).read()
    if data == canonical:
        verified.append(name)
    elif b'\0' not in data and data.replace(b'\r\n', b'\n') == canonical:
        path.write_bytes(canonical)
        changed.append(name)
        verified.append(name)
    else:
        raise SystemExit('Unexpected content mismatch: '+name)
after = git('status', '--porcelain').decode()
if git('diff','--name-only').strip():
    raise SystemExit('Normalization unexpectedly changed git contents')
(root/'evidence'/'checkout_normalization.json').write_text(json.dumps({
    'purpose': 'Windows checkout CRLF to exact canonical HEAD bytes only',
    'count_this_run': len(changed), 'paths_this_run': changed,
    'verified_exact_head_files':len(verified), 'note':'Prior pass replaced CRLF; git status retained stat-only flags, git diff is empty and all regular tracked files now equal HEAD bytes.',
    'git_status_before':before,'git_status_after':after,
    'git_diff_empty':True}, ensure_ascii=False, indent=2), encoding='utf-8')

packages = {}
store = repo/'node_modules'/'.bun'
manifests = list(store.glob('*/node_modules/*/package.json')) + list(store.glob('*/node_modules/@*/*/package.json'))
manifests += list((repo/'node_modules').glob('*/package.json')) + list((repo/'node_modules').glob('@*/*/package.json'))
for manifest in manifests:
    try:
        obj = json.loads(manifest.read_text(encoding='utf-8'))
    except (ValueError, OSError, UnicodeError):
        continue
    if not obj.get('name') or not obj.get('version'):
        continue
    lic = obj.get('license', obj.get('licenses', 'UNKNOWN'))
    key = (obj['name'],obj['version'])
    licenses = [p.name for p in manifest.parent.iterdir() if p.is_file() and p.name.lower().startswith(('license','licence','copying','notice'))]
    packages[key] = {'name':obj['name'],'version':obj['version'],'license':lic,'notices':licenses,'manifest':str(manifest.relative_to(repo))}
items = sorted(packages.values(), key=lambda x:(x['name'],x['version']))
counts = collections.Counter(str(p['license']) for p in items)
direct = json.loads((repo/'package.json').read_text(encoding='utf-8'))
direct_names = set(direct['dependencies'])|set(direct['devDependencies'])
summary = {'scope':'Installed package.json metadata and notice-file existence only; not legal clearance or binary/assets audit',
    'unique_name_versions':len(items),'license_counts':dict(counts),
    'unknown':[p for p in items if p['license']=='UNKNOWN'],
    'direct':[p for p in items if p['name'] in direct_names], 'packages':items}
(root/'evidence'/'dependency_licenses.json').write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'normalized_files':len(changed),'git_clean':not after.strip(),'packages':len(items),'license_counts':dict(counts),'unknown':summary['unknown']}, ensure_ascii=True))
