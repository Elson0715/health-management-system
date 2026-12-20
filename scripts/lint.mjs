import { readdirSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// 轻量 lint：对全部 JS 做语法检查；前端代码不得出现敏感引用（密钥 / 服务端字段 / process.env）。
const ROOT = process.cwd();
const DIRS = ['src', 'public', 'scripts', 'tests'];
const files = [];

function walk(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name === 'node_modules' || name === 'dist') continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (/\.m?js$/.test(name)) files.push(full);
  }
}
for (const d of DIRS) walk(path.join(ROOT, d));

let errors = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file);
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    errors += 1;
    console.error(`[lint] 语法错误：${rel}\n${res.stderr}`);
  }
  if (rel.startsWith(`public${path.sep}`)) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of ['LLM_API_KEY', 'password_hash', 'process.env']) {
      if (text.includes(pattern)) {
        errors += 1;
        console.error(`[lint] 前端代码不应出现敏感引用「${pattern}」：${rel}`);
      }
    }
  }
}

if (errors) {
  console.error(`[lint] 失败：共 ${errors} 个问题`);
  process.exit(1);
}
console.log(`[lint] 通过：${files.length} 个 JS 文件语法正常，前端未发现敏感引用`);
