import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/transcribe.py', import.meta.url));

export function normalizeWords(input, duration) {
  if (!Array.isArray(input)) throw new Error('Expected a timed word list.');
  const words = [];
  for (const word of input) {
    if (
      !word ||
      typeof word.text !== 'string' ||
      !word.text.trim() ||
      !Number.isFinite(word.start) ||
      !Number.isFinite(word.end) ||
      word.end < word.start
    )
      throw new Error('Invalid timed word.');
    const start = Math.max(0, Math.min(duration, word.start));
    const end = Math.min(duration, Math.max(start + 0.001, word.end));
    if (start >= duration) continue;
    if (words.length && start < words.at(-1).start) throw new Error('Word times are out of order.');
    words.push({ text: word.text.trim(), start, end });
  }
  return words;
}

async function generate(asset) {
  const { stdout } = await run(
    'uv',
    [
      'run',
      '--python',
      '3.12',
      '--no-project',
      '--with',
      'faster-whisper==1.2.1',
      'python',
      script,
      asset.path,
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  return normalizeWords(JSON.parse(stdout), asset.duration);
}

export function transcriptService(store, transcribe = generate) {
  const jobs = new Map();
  let queue = Promise.resolve();
  function status(id) {
    const words = store.transcript(id);
    return words ? { status: 'ready', words } : jobs.get(id) || { status: 'missing' };
  }
  function start(asset) {
    const current = status(asset.id);
    if (!['missing', 'failed'].includes(current.status)) return current;
    jobs.set(asset.id, { status: 'working' });
    queue = queue.then(async () => {
      try {
        store.saveTranscript(asset.id, await transcribe(asset));
        jobs.delete(asset.id);
      } catch (error) {
        console.error('Local transcript generation failed:', error.message);
        jobs.set(asset.id, {
          status: 'failed',
          error:
            error.code === 'ENOENT'
              ? 'Install uv to generate a transcript on this Mac.'
              : 'Could not transcribe the audio. Check the linked media and the local Whisper setup, then retry.',
        });
      }
    });
    return jobs.get(asset.id);
  }
  return { status, start };
}
