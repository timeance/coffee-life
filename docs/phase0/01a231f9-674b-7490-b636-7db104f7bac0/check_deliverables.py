"""Read-only delivery consistency checks. Not application acceptance tests."""
import hashlib, io, json, pathlib, re, subprocess, tarfile

root=pathlib.Path(__file__).resolve().parent
workspace=root.parents[2]
manifest=json.loads((root/'input_manifest.json').read_text(encoding='utf-8'))
inputs=[]
for record in manifest['files']:
    path=workspace/record['path']
    actual=hashlib.sha256(path.read_bytes()).hexdigest()
    inputs.append({'path':record['path'],'unchanged':actual==record['sha256']})
reports=['PHASE_0_REPORT.md','SOURCE_AUDIT.md','TECH_VALIDATION.md','ARCHITECTURE_PROPOSAL.md','IMPLEMENTATION_PLAN.md']
files=[]
broken=[]
for name in reports:
    path=root.parent/name
    text=path.read_text(encoding='utf-8')
    for link in re.findall(r'\]\(([^)]+)\)',text):
        target=link.split('#',1)[0].strip('<>')
        if not target or re.match(r'[a-zA-Z]+:',target):
            continue
        if not (path.parent/target).exists():
            broken.append({'report':name,'target':target})
    files.append({'path':name,'bytes':path.stat().st_size,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()})
tech=(root.parent/'TECH_VALIDATION.md').read_text(encoding='utf-8')
coverage={prefix:[f'{prefix}{i:02d}' for i in range(1,count+1) if f'| {prefix}{i:02d} |' not in tech]
          for prefix,count in [('S',16),('X',6),('U',5)]}
plan=(root.parent/'IMPLEMENTATION_PLAN.md').read_text(encoding='utf-8')
plan_coverage={prefix:[f'{prefix}{i:02d}' for i in range(1,count+1) if f'| {prefix}{i:02d} |' not in plan]
          for prefix,count in [('A',14),('B',8),('C',5)]}
# Git archive on this Windows config applies core.autocrlf; compare raw HEAD LF.
source=subprocess.check_output(['git','-c','core.autocrlf=false','-C',str(root/'roastbook'),'archive','HEAD'])
mismatches=[]; tracked=0
archive=tarfile.open(fileobj=io.BytesIO(source),mode='r:')
for member in archive:
    if member.isfile():
        tracked+=1
        if (root/'roastbook'/member.name).read_bytes()!=archive.extractfile(member).read():
            mismatches.append(member.name)
result={'scope':'Documentation/file integrity only, not S/X/U or business acceptance',
    'inputs':inputs,'reports':files,'broken_local_links':broken,
    'missing_tech_ids':coverage,'missing_plan_ids':plan_coverage,
    'roastbook_exact_HEAD_regular_files':tracked,'source_content_mismatches':mismatches}
success=all(i['unchanged'] for i in inputs) and not broken and not any(coverage.values()) and not any(plan_coverage.values()) and not mismatches
result['result']='PASS' if success else 'FAIL'
(root/'evidence'/'delivery_integrity.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'result':result['result'],'input_count':len(inputs),'input_unchanged':sum(i['unchanged'] for i in inputs),
    'report_count':len(files),'broken_links':broken,'missing_tech_ids':coverage,'missing_plan_ids':plan_coverage,
    'source_files':tracked,'source_mismatch_count':len(mismatches),'first_source_mismatches':mismatches[:5]},ensure_ascii=True))
raise SystemExit(0 if success else 1)
