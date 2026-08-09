import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const packageJson = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
const buildDir = path.join(rootDir, 'dist', 'single-html');
const inputPath = path.join(buildDir, 'single-html.html');
const outputName = `class-workbench-v${packageJson.version}-offline.html`;
const outputPath = path.join(rootDir, 'dist', outputName);

let html = await readFile(inputPath, 'utf8');

function resolveBuiltAsset(reference) {
  const clean = reference.replace(/^\.\//, '').replace(/^\//, '');
  return path.join(buildDir, ...clean.split('/'));
}

for (const match of [...html.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi)]) {
  const css = await readFile(resolveBuiltAsset(match[1]), 'utf8');
  const replacement = `<style data-inline="style">\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>`;
  html = html.replace(match[0], () => replacement);
}

for (const match of [...html.matchAll(/<script\b([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi)]) {
  const source = await readFile(resolveBuiltAsset(match[2]), 'utf8');
  const attributes = `${match[1]} ${match[3]}`
    .replace(/\s*crossorigin(?:=["'][^"']*["'])?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const replacement = `<script${attributes ? ` ${attributes}` : ''} data-inline="app">\n${source.replace(/<\/script/gi, '<\\/script')}\n</script>`;
  html = html.replace(match[0], () => replacement);
}

html = html
  .replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi, '')
  .replace(/\n{3,}/g, '\n\n');

await writeFile(outputPath, html, 'utf8');

const document = new JSDOM(html).window.document;
const remainingAssets = [...document.querySelectorAll('script[src], link[href]')]
  .map((element) => element.getAttribute('src') ?? element.getAttribute('href'))
  .filter((reference) => reference && !/^(?:data:|#|https?:|mailto:)/i.test(reference));
if (remainingAssets.length) {
  throw new Error(`单文件仍包含外部资源引用：${remainingAssets.join(', ')}`);
}
if (!html.includes('data-distribution="single-html"') && !html.includes('class-workbench-distribution')) {
  throw new Error('单文件缺少发行标识');
}

const bytes = Buffer.byteLength(html);
const sha256 = createHash('sha256').update(html).digest('hex').toUpperCase();

console.log(`Single HTML: ${outputPath}`);
console.log(`Size: ${bytes} bytes`);
console.log(`SHA-256: ${sha256}`);
