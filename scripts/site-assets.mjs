import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist-site/media', { recursive: true });
await copyFile('docs/evidence/plumb-bybit-recap.mp4', 'dist-site/media/bybit-recap.mp4');
