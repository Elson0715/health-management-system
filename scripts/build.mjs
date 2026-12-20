import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

// 构建：产出可独立部署的 dist/ 目录（源码 + 静态资源 + 种子脚本 + 文档 + 构建元数据）。
const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');
fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

const COPY = ['src', 'public', 'scripts', 'package.json', 'package-lock.json', '.env.example', 'spec.md', 'AI_LOG.md', 'README.md'];
for (const item of COPY) {
  const src = path.join(ROOT, item);
  if (!fs.existsSync(src)) {
    console.warn(`[build] 跳过不存在的条目：${item}`);
    continue;
  }
  fs.cpSync(src, path.join(DIST, item), { recursive: true });
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
let commit = 'unknown';
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
} catch {
  commit = 'unknown';
}
const info = { name: pkg.name, version: pkg.version, builtAt: new Date().toISOString(), commit, node: process.version };
fs.writeFileSync(path.join(DIST, 'BUILD_INFO.json'), JSON.stringify(info, null, 2));

let count = 0;
(function countFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) countFiles(path.join(dir, e.name));
    else count += 1;
  }
})(DIST);

console.log(`[build] 构建完成：dist/ 共 ${count} 个文件（版本 ${pkg.version}，commit ${commit}）`);
