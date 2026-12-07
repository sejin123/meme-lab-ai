import { cp, mkdir, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
await mkdir(dist, { recursive: true });
for (const file of ['index.html', 'css', 'js', 'assets', 'sw.js', 'examples']) {
  await cp(new URL(file, root), new URL(file, dist), { recursive: true });
}
await writeFile(new URL('.nojekyll', dist), '');
console.log('GitHub Pages 정적 파일을 dist/에 준비했습니다.');
