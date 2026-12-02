#!/usr/bin/env node
// Only inspect Git-tracked working-tree files; never recursively walk the workspace.
import { execFileSync } from 'node:child_process';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const forbiddenDirectories = new Set([
  'node_modules', '.git', '.publish', '.test-data', '.cache', 'cache', '.npm', 'npm-cache',
  '.pnpm-store', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.vite',
  '.vitest', 'dist', 'coverage', 'test-output', 'test-results', 'playwright-report',
  '.aws', '.codex', '.agents',
]);

function placeholder(value) {
  value = value.trim();
  return !value.trim() || /^(?:<[^>]+>|\$\{[^}]+\}|\*+|x+|changeme|change-me|your[-_].*)$/i.test(value)
    || /(?:^|[-_])(?:test(?:-only)?|synthetic|dummy|example|placeholder|fixture)(?:[-_]|$)/i.test(value)
    || value === 'must-not-be-kept';
}

function decode(bytes) {
  // Do not skip NUL-containing files: Windows exports may be UTF-16/UTF-32.
  if (bytes.length >= 4 && ((bytes[0] === 255 && bytes[1] === 254 && bytes[2] === 0 && bytes[3] === 0)
    || (bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 254 && bytes[3] === 255))) {
    const little = bytes[0] === 255;
    let text = '';
    for (let offset = 4; offset + 4 <= bytes.length; offset += 4) {
      const point = little ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset);
      text += point <= 0x10ffff ? String.fromCodePoint(point) : '\ufffd';
    }
    return text;
  }
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return bytes.toString('utf8').replaceAll('\0', '');
}

/** Returns categories only: credential values must never appear in CI output. */
export function inspectTrackedFile(name, bytes) {
  const issues = [];
  const parts = name.replaceAll('\\', '/').split('/');
  const basename = parts.at(-1).toLowerCase();
  if (parts.some(p => p === '..' || p === '.' || !p) || isAbsolute(name) || /^[A-Za-z]:/.test(name)) issues.push('unsafe tracked path');
  if (parts.slice(0, -1).some(p => forbiddenDirectories.has(p.toLowerCase()))) issues.push('dependency/cache/generated/private directory');
  if (/\.(?:sqlite3?|db)(?:[-.](?:wal|shm|journal))?$/i.test(basename)
    || /\.(?:partial|restore|before-restore)-/i.test(basename)) issues.push('database or runtime recovery file');
  if (/^\.env(?:\.|$)/i.test(basename) && !/^\.env\.(?:example|sample|template)$/i.test(basename)) issues.push('private environment file');
  if (/\.(?:pem|key|p12|pfx|jks|keystore|local)$/i.test(basename)
    || /^(?:id_(?:rsa|dsa|ecdsa|ed25519)|credentials(?:\.json)?|\.npmrc|\.netrc|\.pypirc)$/i.test(basename)
    || /(?:^|[-_.])(?:password|secrets?|credentials)(?:[-_.].*)?\.(?:txt|json|ya?ml)$/i.test(basename)) issues.push('credential/configuration file');
  if (/\.tsbuildinfo$/i.test(basename) || ['.ds_store', 'thumbs.db'].includes(basename)) issues.push('generated/editor artifact');
  if (bytes.length > MAX_FILE_BYTES) { issues.push('file exceeds 5 MiB'); return issues; }

  const text = decode(bytes);
  const patterns = [
    ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/g],
    ['GitHub credential', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
    ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
    ['API credential', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g],
    ['Google API key', /\bAIza[A-Za-z0-9_-]{35}\b/g],
    ['Slack credential', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
    ['Bearer credential', /\bBearer[ \t]+([A-Za-z0-9._~+\/-]{16,}={0,2})/gi],
    ['literal credential assignment', /["']?\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|passwd)["']?\s*[:=]\s*["']([^"'\r\n]{8,})["']/gi],
    ['URL credential', /\bhttps?:\/\/[^\s/:@]+:([^\s/@]+)@/gi],
  ];
  for (const [kind, pattern] of patterns) {
    if ([...text.matchAll(pattern)].some(match => {
      const value = match[1] ?? match[0];
      // Exact, deliberately invalid test literals; tests otherwise receive the same scan.
      const fixture = kind === 'literal credential assignment'
        && ((name === 'tests/ai.test.ts' && ['edited-in-memory', 'badrnsecret'].includes(value.replaceAll('\\', '')))
          || (name === 'tests/recipeShare.test.ts' && value === 'not-allowed'));
      const invalidURL = kind === 'URL credential'
        && /^https?:\/\/user:(?:password|secret)@$/i.test(match[0])
        && /^(?:[a-z0-9-]+\.)*(?:invalid|example|example\.(?:com|net|org))(?=[:/\s"'`?#]|$)/i
          .test(text.slice(match.index + match[0].length));
      return !fixture && !invalidURL && !placeholder(value);
    })) issues.push(kind);
  }
  return issues;
}

export async function checkRepository(directory = process.cwd()) {
  const root = await realpath(directory);
  const git = args => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const top = await realpath(git(['rev-parse', '--show-toplevel']).trim());
  if (relative(root, top) !== '') throw new Error('Run the check from the Git repository root.');
  const names = [...new Set(git(['ls-files', '--cached', '-z']).split('\0').filter(Boolean))];
  if (!names.length) throw new Error('No tracked files were found; nothing was checked.');
  const failures = [];
  for (const name of names) {
    const full = resolve(root, name), rel = relative(root, full);
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) { failures.push([name, ['unsafe tracked path']]); continue; }
    try {
      const info = await lstat(full);
      if (!info.isFile() || info.isSymbolicLink()) { failures.push([name, ['tracked file must be a regular file (no symlinks/submodules)']]); continue; }
      // Reject forbidden/large files before reading their contents, even if a cache was tracked accidentally.
      const preliminary = inspectTrackedFile(name, Buffer.alloc(0));
      if (info.size > MAX_FILE_BYTES) preliminary.push('file exceeds 5 MiB');
      const issues = preliminary.length ? preliminary : inspectTrackedFile(name, await readFile(full));
      if (issues.length) failures.push([name, issues]);
    } catch { failures.push([name, ['tracked file is missing or unreadable']]); }
  }
  return { checked: names.length, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { checked, failures } = await checkRepository();
    for (const [name, issues] of failures) console.error(`${JSON.stringify(name)}: ${issues.join('; ')}`);
    if (failures.length) {
      console.error(`Repository check failed: ${failures.length} of ${checked} tracked files rejected. Credential values are not printed.`);
      process.exitCode = 1;
    } else console.log(`Repository check passed: ${checked} tracked files checked; untracked files were not traversed.`);
  } catch {
    console.error('Repository check could not inspect tracked files. Run from a readable Git worktree root; no pass was recorded.');
    process.exitCode = 1;
  }
}
