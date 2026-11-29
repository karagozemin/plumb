import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist-site/media', { recursive: true });
await copyFile('docs/evidence/plumb-bybit-recap.mp4', 'dist-site/media/bybit-recap.mp4');
await copyFile('site-media/plumb-line.webp', 'dist-site/media/plumb-line.webp');
await copyFile('docs/evidence/g2-bybit-restored.png', 'dist-site/media/g2-restored.png');
await copyFile('site-media/optics.webp', 'dist-site/media/optics.webp');
