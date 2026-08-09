import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { zipSync } from 'fflate';

const sourceDirectory = path.resolve(process.argv[2] || 'dist/client');
const outputFile = path.resolve(process.argv[3] || 'dist/banji-cloudbase.zip');

async function collectFiles(directory, prefix = '') {
  const files = {};
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    const zipPath = path.posix.join(prefix, entry.name);
    if (entry.isDirectory()) {
      Object.assign(files, await collectFiles(absolutePath, zipPath));
    } else {
      files[zipPath] = new Uint8Array(await readFile(absolutePath));
    }
  }

  return files;
}

const files = await collectFiles(sourceDirectory);
if (!files['index.html']) throw new Error('发布目录根部缺少 index.html');
if (Object.keys(files).some((name) => name.includes('\\'))) throw new Error('ZIP 路径中存在反斜杠');

await writeFile(outputFile, zipSync(files, { level: 9 }));
console.log(`CloudBase ZIP 已生成：${outputFile}`);
console.log(`文件数：${Object.keys(files).length}，入口：index.html`);
