import { pathToFileURL } from 'node:url';
import { basename } from 'node:path';
import { probeMedia } from './media.mjs';

const escape = (value) =>
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const invalid = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};

export function retainedSpans(durationFrames, fps, comments) {
  const cuts = comments
    .filter((c) => c.passage?.cut && !c.resolved && c.endTime > c.time)
    .sort((a, b) => a.time - b.time);
  if (!cuts.length) invalid('Mark a passage for cut first.');
  let next = 0;
  const kept = [];
  for (const cut of cuts) {
    const start = Math.min(durationFrames, Math.max(0, Math.round(cut.time * fps)));
    const end = Math.min(durationFrames, Math.max(start + 1, Math.round(cut.endTime * fps)));
    if (start > next) kept.push([next, start]);
    next = Math.max(next, end);
  }
  if (next < durationFrames) kept.push([next, durationFrames]);
  if (!kept.length)
    invalid('The marks cover the entire video. Keep at least one frame to export a timeline.');
  return kept;
}

export async function cutTimeline(asset, comments) {
  const { streams } = await probeMedia(asset.path);
  const source = streams.find((s) => s.codec_type === 'video');
  const base = Math.max(1, Math.round(asset.fps)),
    fractional = Math.abs(asset.fps - (base * 1000) / 1001) < 0.005;
  const fps = fractional ? (base * 1000) / 1001 : base;
  const length = Math.max(1, Math.round(Number(source.duration || asset.duration) * fps));
  const spans = retainedSpans(length, fps, comments);
  const duration = spans.reduce((sum, [a, b]) => sum + b - a, 0);
  const rate = `<rate><timebase>${base}</timebase><ntsc>${fractional ? 'TRUE' : 'FALSE'}</ntsc></rate>`;
  const videoFormat = `<samplecharacteristics>${rate}<width>${asset.width}</width><height>${asset.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics>`;
  const audio = streams.filter((s) => s.codec_type === 'audio');
  const sample = (s) =>
    `<samplecharacteristics><samplerate>${s.sample_rate}</samplerate><depth>16</depth></samplecharacteristics>`;
  const name = escape(basename(asset.path));
  const url = escape(pathToFileURL(asset.path).href.replace('file:///', 'file://localhost/'));
  const sourceAudio = audio
    .map((s) => `<audio>${sample(s)}<channelcount>${s.channels}</channelcount></audio>`)
    .join('');
  const file = `<file id="source"><name>${name}</name><pathurl>${url}</pathurl>${rate}<duration>${length}</duration><media><video>${videoFormat}</video>${sourceAudio}</media></file>`;
  const channels = audio.flatMap((s) =>
    s.channels <= 2 ? [s.channels] : Array.from({ length: s.channels }, () => 1),
  );
  const kinds = ['video', ...channels.map(() => 'audio')];
  function track(index) {
    const channel = channels[index - 1] === 2 ? 'stereo' : 'mono';
    const sourceIndex = 1 + channels.slice(0, Math.max(0, index - 1)).reduce((n, c) => n + c, 0);
    const sourceTrack = index
      ? `<sourcetrack><mediatype>audio</mediatype><trackindex>${sourceIndex}</trackindex></sourcetrack>`
      : '';
    const clipType = index ? ` premiereChannelType="${channel}"` : '';
    const trackType = index
      ? ` premiereTrackType="${channel === 'stereo' ? 'Stereo' : 'Mono'}"`
      : '';
    let position = 0;
    const clips = spans
      .map(([from, to], i) => {
        const start = position;
        position += to - from;
        const links = kinds
          .map(
            (kind, j) =>
              `<link><linkclipref>clip-${j}-${i}</linkclipref><mediatype>${kind}</mediatype><trackindex>${Math.max(1, j)}</trackindex><clipindex>${i + 1}</clipindex></link>`,
          )
          .join('');
        const mediaFile = index === 0 && i === 0 ? file : '<file id="source"/>';
        return `<clipitem id="clip-${index}-${i}"${clipType}><name>${name}</name><enabled>TRUE</enabled><duration>${length}</duration>${rate}<start>${start}</start><end>${position}</end><in>${from}</in><out>${to}</out>${mediaFile}${sourceTrack}${links}</clipitem>`;
      })
      .join('');
    return `<track${trackType}>${clips}<enabled>TRUE</enabled><locked>FALSE</locked></track>`;
  }
  const picture = `<video><format>${videoFormat}</format>${track(0)}</video>`;
  const sound = audio.length
    ? `<audio><numOutputChannels>${Math.max(2, ...audio.map((s) => s.channels))}</numOutputChannels><format>${sample(audio[0])}</format>${channels.map((_, i) => track(i + 1)).join('')}</audio>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5"><sequence id="rough-cut"><name>${escape(asset.title)} — transcript cut</name><duration>${duration}</duration>${rate}<media>${picture}${sound}</media></sequence></xmeml>`;
}
