import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';

const ignoredPrefixes = ['node_modules/', 'dist/', 'data/', 'coverage/', '.git/'];
const ignoredExtensions = new Set([
  '.avif', '.db', '.gif', '.ico', '.jpeg', '.jpg', '.mp3', '.mp4', '.pdf',
  '.png', '.sqlite', '.sqlite3', '.ttf', '.webm', '.webp', '.woff', '.woff2',
]);

const repositoryFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
  encoding: 'utf8',
}).split('\0').filter(Boolean);

const providerRules = [
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g],
  ['github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
  ['aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{30,}\b/g],
  ['facebook-token', /\bEAA[A-Za-z0-9]{20,}\b/g],
  ['openai-compatible-key', /\b(?:sk-(?:proj-|ant-)?|gsk_)[A-Za-z0-9_-]{20,}\b/g],
  ['stripe-live-key', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/g],
  ['sendgrid-key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g],
  ['resend-key', /\bre_[A-Za-z0-9_-]{20,}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
  ['telegram-token', /\b\d{8,12}:[A-Za-z0-9_-]{30,}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ['credential-in-url', /https?:\/\/[^\s/:]+:[^\s/@]+@/gi],
];

const sensitiveName = String.raw`(?:pass(?:word|wd)?|pwd|api(?:[_ -]?(?:key|token)|Key|Token)|app(?:[_ -]?secret|Secret)|client(?:[_ -]?secret|Secret)|access(?:[_ -]?token|Token)|refresh(?:[_ -]?token|Token)|bot(?:[_ -]?token|Token)|page(?:[_ -]?token|Token)|jwt(?:[_ -]?secret|Secret)|private(?:[_ -]?key|Key))`;
const quotedAssignment = new RegExp(
  String.raw`\b${sensitiveName}\b\s*(?:=|:|\|)\s*[\x60'"]([^\x60'"]{8,})[\x60'"]`,
  'gi',
);
const envFallback = new RegExp(
  String.raw`(?:os\.(?:getenv|environ\.get)\(\s*["'][^"']*${sensitiveName}[^"']*["']\s*,\s*|process\.env\.[A-Z0-9_]*${sensitiveName}[A-Z0-9_]*\s*(?:\|\||\?\?)\s*)["']([^"']{8,})["']`,
  'gi',
);
const bearerLiteral = /\bBearer\s+([A-Za-z0-9_.+/=-]{16,})\b/gi;
const unquotedEnvAssignment = new RegExp(
  String.raw`^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]*${sensitiveName}[A-Z0-9_]*[ \t]*=[ \t]*([^\s#]{8,})`,
  'gim',
);

function isSafeExample(value) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return true;
  // A captured fragment containing code separators is a quoted log/UI label,
  // not the assigned credential value. Keep this scanner high-confidence.
  if (/[\s,;(){}]/.test(normalized)) return true;
  if (/^(?:https?:\/\/|\$\{|process\.(?:env|argv)|os\.(?:getenv|environ)|sys\.argv)/.test(normalized)) return true;
  if (/^\$argon2(?:id|i|d)\$/.test(normalized)) return true;
  return [
    'redacted', 'placeholder', 'example', 'change-me', 'changeme', 'your-',
    'your_', 'xxx', 'dummy', 'sample', 'required_', 'required-', 'use_',
    'new_password', 'app_secret', 'user_token', 'secret-here', 'test-secret',
    'test_', 'test-', 'fixture', 'fake',
    'dev-token', '<', '[redacted',
  ].some((marker) => normalized.includes(marker)) || /^([*x])\1{7,}$/i.test(normalized);
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

const findings = [];

for (const file of repositoryFiles) {
  const normalizedPath = file.replaceAll('\\', '/');
  if (ignoredPrefixes.some((prefix) => normalizedPath.startsWith(prefix))) continue;
  if (ignoredExtensions.has(extname(normalizedPath).toLowerCase())) continue;

  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;

  const allowedLines = new Set();
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.includes('secret-scan: allow')) allowedLines.add(index + 1);
  });

  const record = (rule, match, candidate = '') => {
    const line = lineNumberAt(text, match.index);
    // Unit tests intentionally exercise password/secret validation with
    // synthetic literals. Provider-shaped tokens and private keys above are
    // still scanned in tests.
    if (normalizedPath.startsWith('tests/') && rule.startsWith('credential-')) return;
    if (allowedLines.has(line) || isSafeExample(candidate)) return;
    findings.push({ file: normalizedPath, line, rule });
  };

  for (const [rule, pattern] of providerRules) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) record(rule, match);
  }

  for (const [rule, pattern] of [
    ['credential-literal', quotedAssignment],
    ['credential-env-fallback', envFallback],
    ['credential-env-literal', unquotedEnvAssignment],
    ['bearer-literal', bearerLiteral],
  ]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) record(rule, match, match[1]);
  }
}

findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule));

if (findings.length > 0) {
  console.error(`Secret scan failed with ${findings.length} potential credential(s).`);
  for (const finding of findings) {
    console.error(`${finding.file}:${finding.line} [${finding.rule}]`);
  }
  console.error('The scanner never prints credential values. Rotate real credentials before redacting them.');
  process.exit(1);
}

console.log(`Secret scan passed (${repositoryFiles.length} repository files checked).`);
