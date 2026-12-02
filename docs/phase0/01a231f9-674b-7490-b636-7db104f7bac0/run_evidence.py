"""Phase 0 command recorder; no business implementation."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time

sys.stdout.reconfigure(encoding='utf-8')

root = Path(__file__).resolve().parent
name, cwd, *command = sys.argv[1:]
logs = root / 'evidence'
logs.mkdir(exist_ok=True)
env = os.environ.copy()
for key in list(env):
    if key == 'TEST_DATABASE_URL' or key.startswith(('DATABASE_', 'POSTGRES_', 'AI_', 'OPENAI_', 'AWS_', 'AUTH_', 'POSTHOG_')):
        env.pop(key)
env.update({'BUN_INSTALL_CACHE_DIR': str(root / 'cache' / 'bun'),
            'TEMP': str(root / 'cache' / 'tmp'), 'TMP': str(root / 'cache' / 'tmp'),
            'BUN_TMPDIR': str(root / 'cache' / 'tmp'), 'BUN_INSTALL': str(root / 'tools'),
            'TMPDIR': str(root / 'cache' / 'tmp'), 'BUN_RUNTIME_TRANSPILER_CACHE_PATH': '0',
            'CI': 'true', 'DO_NOT_TRACK': '1', 'USAGE_STATISTICS_DISABLED': 'true',
            'PYTHONIOENCODING': 'utf-8'})
Path(env['TEMP']).mkdir(parents=True, exist_ok=True)
env['PATH'] = str(root / 'tools') + os.pathsep + env.get('PATH', '')
start = time.monotonic()
with (logs / (name + '.log')).open('w', encoding='utf-8') as out:
    proc = subprocess.run(command, cwd=cwd, env=env, stdout=out, stderr=subprocess.STDOUT)
result = {'command': command, 'cwd': cwd, 'exit_code': proc.returncode,
          'elapsed_seconds': round(time.monotonic()-start, 3),
          'log': str(logs / (name + '.log'))}
(logs / (name + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=False))
print((logs / (name + '.log')).read_text(encoding='utf-8', errors='replace')[-7000:])
sys.exit(proc.returncode)
