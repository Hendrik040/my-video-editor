import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createStore } from '../../server/store.mjs';
import { inspectMedia, thumbnail } from '../../server/media.mjs';
const dir = mkdtempSync(join(tmpdir(), 'cutroom-browser-'));
process.env.STUDIO_DATA_DIR = dir;
process.env.PORT = '4337';
process.env.NODE_ENV = 'production';
const fixture = join(dir, 'sample.mp4');
execFileSync('ffmpeg', [
  '-v',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=640x360:rate=30',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=48000',
  '-t',
  '4',
  '-c:v',
  'libx264',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-movflags',
  '+faststart',
  '-y',
  fixture,
]);
mkdirSync('test-results', { recursive: true });
writeFileSync('test-results/fixture-path.txt', fixture);
const s = createStore(dir),
  p = s.addProject({ name: 'Browser test project' }),
  m = await inspectMedia(fixture);
for (const title of ['Cut one', 'Cut two'])
  await thumbnail(
    s.addAsset({ ...m, projectId: p.id, title, description: 'Isolated browser test' }),
    dir,
  );
const raw = s.addProject({ name: 'Raw camera test' });
s.db.prepare('UPDATE projects SET createdAt=? WHERE id=?').run('2000-01-01T00:00:00Z', raw.id);
for (let i = 1; i <= 13; i++) {
  const a = s.addAsset({
    ...m,
    projectId: raw.id,
    title: `Raw take ${String(i).padStart(2, '0')}`,
    description: 'Full camera recording',
    sourcePath: fixture,
    cameraProxyPath: fixture,
  });
  await thumbnail(a, dir);
  if (i === 12)
    s.addComment({
      assetId: a.id,
      author: 'Reviewer',
      body: 'Keep this good moment.',
      time: 1,
      kind: 'keep',
    });
}
const sections = s.addProject({ name: 'Section test' });
s.db.prepare('UPDATE projects SET createdAt=? WHERE id=?').run('2000-01-01T00:00:00Z', sections.id);
for (const title of ['Recommended — Take 03', 'Alternative — Take 17']) {
  await thumbnail(
    s.addAsset({
      ...m,
      projectId: sections.id,
      title,
      sourcePath: fixture,
      sourceIn: 75.5,
      sourceOut: 79.5,
    }),
    dir,
  );
}
const transcriptProject = s.addProject({ name: 'Transcript fixture' });
s.db
  .prepare('UPDATE projects SET createdAt=? WHERE id=?')
  .run('2000-01-01T00:00:00Z', transcriptProject.id);
const transcriptCut = s.addAsset({
  ...m,
  projectId: transcriptProject.id,
  title: 'Word-timed review',
});
s.saveTranscript(transcriptCut.id, [
  { text: 'First', start: 0.25, end: 0.65 },
  { text: 'draft.', start: 0.65, end: 1 },
  { text: 'Trim', start: 1.25, end: 1.6 },
  { text: 'this', start: 1.6, end: 1.85 },
  { text: 'aside.', start: 1.85, end: 2.5 },
  { text: 'Continue.', start: 3, end: 3.8 },
]);
s.close();
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
await import('../../server/index.mjs');
