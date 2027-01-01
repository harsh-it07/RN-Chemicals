import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const SCAN_HISTORY = process.argv.includes("--history");

const SECRET_PATTERNS = [
  { name: "Supabase Secret Key", regex: /sb_secret_[A-Za-z0-9_-]{8,}/g },
  { name: "Private Key Block", regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { name: "Postgres URI With Password", regex: /postgres(?:ql)?:\/\/[^:\s]+:[^@\s[\]]+@/g },
  { name: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "Cloudinary URL With Secret", regex: /cloudinary:\/\/[0-9]+:[A-Za-z0-9_-]{10,}@/g },
  { name: "Cloudinary API Secret Assignment", regex: /CLOUDINARY_API_SECRET\s*[:=]\s*["']?[A-Za-z0-9_-]{16,}["']?/g },
  { name: "GitHub Token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g },
  { name: "Google API Key", regex: /AIza[0-9A-Za-z_-]{35}/g },
  { name: "Slack Token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "OpenAI/Stripe Secret Key", regex: /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: "Signed JWT Token", regex: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{16,}/g },
];

const IGNORE_DIRS = new Set([".git", "node_modules", ".temp", ".branches"]);

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".jsonc",
  ".css",
  ".sql",
  ".py",
  ".md",
  ".yml",
  ".yaml",
  ".toml",
  ".html",
  ".example",
  ".sh",
  ".ps1",
]);

const SKIP_FILES = new Set([
  ".env.local",
  "package-lock.json",
  "tsconfig.tsbuildinfo",
]);

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      if (entry.name.startsWith(".env") && entry.name !== ".env.example") continue;
      const ext = path.extname(entry.name);
      if (
        TEXT_EXTENSIONS.has(ext) ||
        entry.name === ".gitignore" ||
        entry.name === "Dockerfile"
      ) {
        results.push(full);
      }
    }
  }
  return results;
}

function redact(value) {
  if (value.length <= 14) return "[REDACTED]";
  return `${value.slice(0, 8)}...[REDACTED]...${value.slice(-4)}`;
}

const findings = [];

// Verify .env.local never puts secret-sounding names behind NEXT_PUBLIC_ (reads key names only).
const envLocal = path.join(ROOT, ".env.local");
if (fs.existsSync(envLocal)) {
  const lines = fs.readFileSync(envLocal, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*(NEXT_PUBLIC_[A-Z0-9_]+)\s*=/);
    if (
      m &&
      /(SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY|ACCESS_TOKEN|ACCESS_KEY|API_KEY|CLOUDINARY_)/i.test(
        m[1],
      )
    ) {
      findings.push({
        file: ".env.local",
        rule: "Forbidden NEXT_PUBLIC_ Secret Name",
        sample: m[1],
      });
    }
  }
}

const scanDirs = [
  "app",
  "components",
  "lib",
  "scripts",
  "supabase",
  "tests",
  ".github",
  path.join(".next", "static"),
  path.join(".next", "server"),
];

const files = [
  ...scanDirs.flatMap((d) => walk(path.join(ROOT, d))),
  ...fs
    .readdirSync(ROOT, { withFileTypes: true })
    .filter(
      (e) =>
        e.isFile() &&
        !SKIP_FILES.has(e.name) &&
        (!e.name.startsWith(".env") || e.name === ".env.example"),
    )
    .map((e) => path.join(ROOT, e.name))
    .filter(
      (p) =>
        TEXT_EXTENSIONS.has(path.extname(p)) ||
        path.basename(p) === ".gitignore" ||
        path.basename(p) === "Dockerfile",
    ),
];

for (const file of files) {
  let content;
  try {
    content = fs.readFileSync(file, "utf8");
  } catch {
    continue;
  }
  const rel = path.relative(ROOT, file);
  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    const matches = content.match(rule.regex);
    if (!matches) continue;
    for (const match of matches) {
      findings.push({ file: rel, rule: rule.name, sample: redact(match) });
    }
  }
}

console.log(
  `Scanned ${files.length} files (source, config, CI, migrations, tests, and .next build).`,
);

if (SCAN_HISTORY) {
  let commitCount = 0;
  try {
    const commits = execFileSync("git", ["rev-list", "--all"], {
      cwd: ROOT,
      encoding: "utf8",
    })
      .split(/\r?\n/)
      .filter(Boolean);
    commitCount = commits.length;

    for (const sha of commits) {
      const diff = execFileSync(
        "git",
        ["show", "--pretty=format:", "--unified=0", sha],
        {
          cwd: ROOT,
          encoding: "utf8",
          maxBuffer: 25 * 1024 * 1024,
        },
      );
      for (const rule of SECRET_PATTERNS) {
        rule.regex.lastIndex = 0;
        const matches = diff.match(rule.regex);
        if (!matches) continue;
        for (const match of matches) {
          findings.push({
            file: `git:${sha.slice(0, 7)}`,
            rule: rule.name,
            sample: redact(match),
          });
        }
      }
    }
    console.log(`Scanned ${commitCount} git commit(s) in repository history.`);
  } catch (err) {
    console.error("FAIL: Could not inspect git history:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (findings.length > 0) {
  console.error(`FAIL: Found ${findings.length} potential confidential secret(s):`);
  for (const f of findings) {
    console.error(`  - [${f.rule}] ${f.file}: ${f.sample}`);
  }
  process.exit(1);
}
console.log("PASS: 0 confidential secrets detected.");
