import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, MessageSquare, Scissors, Download, X } from 'lucide-react';
import { api, timecode, type Asset, type Comment, type TimedWord } from './types';

type Result =
  | { status: 'ready'; words: TimedWord[] }
  | { status: 'missing' | 'working' | 'failed'; error?: string };
type Selection = { anchor: number; head: number };
type Props = {
  asset: Asset;
  author: string;
  time: number;
  comments: Comment[];
  onSeek: (t: number) => void;
  onRefresh: () => Promise<void>;
};
const empty: TimedWord[] = [];
function paragraphStarts(words: TimedWord[]) {
  const starts: number[] = [];
  for (let i = 0; i < words.length; i++) {
    const count = i - (starts.at(-1) ?? 0);
    if (
      i === 0 ||
      words[i].start - words[i - 1].end > 1.5 ||
      count >= 80 ||
      (count >= 28 && /[.!?]["”']?$/.test(words[i - 1].text))
    )
      starts.push(i);
  }
  return starts;
}
function wordAtPlayhead(words: TimedWord[], t: number) {
  if (!words.length) return -1;
  let lo = 0,
    hi = words.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (words[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return 0;
  if (lo < words.length && words[lo].start - t < t - words[lo - 1].end) return lo;
  return lo - 1;
}

function revealWord(viewport: HTMLDivElement | null, index: number, center = false) {
  const word = viewport?.querySelector<HTMLElement>(`[data-word="${index}"]`);
  if (!viewport || !word) return;
  const bounds = word.getBoundingClientRect();
  const top = viewport.getBoundingClientRect().top + viewport.clientTop;
  const height = viewport.clientHeight;
  const inset = Math.min(height * 0.15, 42);
  if (center || bounds.top < top + inset || bounds.bottom > top + height - inset) {
    viewport.scrollTop += (bounds.top + bounds.bottom) / 2 - top - height / 2;
  }
}

const Paragraph = memo(function Paragraph({
  words,
  from,
  to,
  first,
  last,
  active,
  focus,
  current,
  marks,
}: {
  words: TimedWord[];
  from: number;
  to: number;
  first: number;
  last: number;
  active: number;
  focus: number;
  current: boolean;
  marks: Uint8Array;
}) {
  return (
    <p className={current ? 'transcript-row current' : 'transcript-row'}>
      <time aria-hidden="true">{timecode(words[from].start)}</time>
      <span>
        {words.slice(from, to).map((word, k) => {
          const i = from + k;
          return (
            <Fragment key={i}>
              <span
                role="button"
                tabIndex={i === focus ? 0 : -1}
                data-word={i}
                className={[
                  'spoken-word',
                  i === active ? 'speaking' : '',
                  i >= first && i <= last ? 'selected' : '',
                  marks[i] === 2 ? 'cut-mark' : marks[i] === 1 ? 'note-mark' : '',
                ].join(' ')}
                aria-current={i === active ? 'true' : undefined}
              >
                {word.text}
              </span>{' '}
            </Fragment>
          );
        })}
      </span>
    </p>
  );
});

function savedDraft(key: string): { selection: Selection | null; note: string } {
  try {
    const d = JSON.parse(localStorage.getItem(key) || '{}');
    return {
      selection:
        Number.isInteger(d.selection?.anchor) && Number.isInteger(d.selection?.head)
          ? d.selection
          : null,
      note: typeof d.note === 'string' ? d.note : '',
    };
  } catch {
    return { selection: null, note: '' };
  }
}

export function Transcript({ asset, author, time, comments, onSeek, onRefresh }: Props) {
  const url = '/assets/' + asset.id + '/transcript';
  const key = 'cutroom-passage-draft-' + asset.id;
  const [draft] = useState(() => savedDraft(key));
  const [result, setResult] = useState<Result | null>(null),
    [open, setOpen] = useState<boolean | null>(null);
  const [selection, setSelection] = useState<Selection | null>(draft.selection),
    [note, setNote] = useState(draft.note);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState('');
  const [chooseEnd, setChooseEnd] = useState(false);
  const body = useRef<HTMLDivElement>(null),
    mounted = useRef(false);
  const words = result?.status === 'ready' ? result.words : empty;
  const expanded = open ?? result?.status === 'ready';
  const first = selection ? Math.min(selection.anchor, selection.head) : -1,
    last = selection ? Math.max(selection.anchor, selection.head) : -1;
  const selected = first >= 0 && last < words.length;
  const currentWord = wordAtPlayhead(words, time);
  const nearWord = words[currentWord];
  const active = nearWord && time >= nearWord.start && time < nearWord.end ? currentWord : -1;
  const focus = selected ? selection!.head : currentWord;
  useLayoutEffect(() => {
    if (expanded) revealWord(body.current, currentWord);
  }, [expanded, currentWord, time, words]);
  const starts = useMemo(() => paragraphStarts(words), [words]);
  const cutCount = comments.filter((c) => c.passage?.cut && !c.resolved).length;
  const marks = useMemo(() => {
    const out = new Uint8Array(words.length);
    for (const c of comments) {
      if (!c.passage || c.resolved) continue;
      const { first, last, cut } = c.passage;
      for (let i = Math.max(0, first); i <= Math.min(last, words.length - 1); i++)
        out[i] = Math.max(out[i], cut ? 2 : 1);
    }
    return out;
  }, [comments, words]);
  useEffect(() => {
    try {
      if (selection || note) localStorage.setItem(key, JSON.stringify({ selection, note }));
      else localStorage.removeItem(key);
    } catch {}
  }, [selection, note, key]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await api<Result>(url, { signal: abort.signal });
        if (abort.signal.aborted) return;
        setResult(next);
        if (next.status === 'working') timer = setTimeout(load, 2000);
      } catch (e) {
        if (!abort.signal.aborted) setResult({ status: 'failed', error: (e as Error).message });
      }
    };
    void load();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [url, result?.status === 'working']);
  async function generate() {
    setBusy(true);
    setError('');
    try {
      const next = await api<Result>(url, { method: 'POST' });
      if (mounted.current) setResult(next);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  function select(anchor: number, head: number) {
    if (busy) return;
    setSelection({ anchor, head });
    setChooseEnd(false);
    setSaved('');
    setError('');
    onSeek(words[Math.min(anchor, head)].start);
  }
  function indexOf(node: Node | null) {
    const el = node instanceof Element ? node : node?.parentElement;
    const word = el?.closest<HTMLElement>('[data-word]');
    return word && body.current?.contains(word) ? Number(word.dataset.word) : null;
  }
  function readDrag() {
    const s = window.getSelection();
    if (
      !s ||
      s.isCollapsed ||
      !s.rangeCount ||
      !body.current?.contains(s.anchorNode) ||
      !body.current.contains(s.focusNode)
    )
      return false;
    const range = s.getRangeAt(0);
    const nodes = Array.from(body.current.querySelectorAll<HTMLElement>('[data-word]')).filter(
      (el) =>
        range.intersectsNode(el) &&
        el.firstChild &&
        range.comparePoint(el.firstChild, el.textContent!.length) >= 0 &&
        range.comparePoint(el.firstChild, 0) <= 0,
    );
    if (!nodes.length) return false;
    select(Number(nodes[0].dataset.word), Number(nodes.at(-1)!.dataset.word));
    return true;
  }
  function clear() {
    setSelection(null);
    setChooseEnd(false);
    setNote('');
    window.getSelection()?.removeAllRanges();
  }
  async function exportTimeline() {
    setError('');
    try {
      const response = await fetch('/api/assets/' + asset.id + '/cut-timeline');
      if (!response.ok)
        throw new Error((await response.json()).error || 'Could not export the timeline.');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = asset.title + ' - transcript cut.xml';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    }
  }
  async function post(cut: boolean) {
    if (!selected || busy || (!cut && !note.trim())) return;
    setBusy(true);
    setError('');
    try {
      await api('/assets/' + asset.id + '/passages', {
        method: 'POST',
        body: JSON.stringify({ first, last, cut, body: note, author }),
      });
      if (!mounted.current) return;
      clear();
      setSaved(cut ? 'Passage marked for cut.' : 'Passage comment saved.');
      await onRefresh();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <section className="transcript" aria-label="Transcript">
      <button
        className="transcript-toggle"
        type="button"
        aria-expanded={Boolean(expanded)}
        aria-controls={'script-' + asset.id}
        onClick={() => setOpen(!expanded)}
      >
        <FileText size={17} />
        <strong>Transcript</strong>
        {words.length > 0 && <small>{words.length.toLocaleString()} words</small>}
        {words.length > 0 && (
          <time className="transcript-clock" aria-label="Transcript playhead">
            {timecode(time)}
          </time>
        )}
        <ChevronDown size={17} className={expanded ? 'expanded' : ''} />
      </button>
      {expanded && (
        <div id={'script-' + asset.id}>
          {result?.status === 'ready' && words.length > 0 ? (
            <>
              <div className="transcript-tools">
                <span>
                  Click a word to seek. Drag across words or Shift-click to select a passage.
                </span>
                <button
                  className="button"
                  onClick={() => revealWord(body.current, currentWord, true)}
                >
                  Show current passage
                </button>
                {cutCount > 0 && (
                  <button className="button" onClick={exportTimeline}>
                    <Download size={14} /> Export Premiere timeline ({cutCount})
                  </button>
                )}
              </div>
              <div
                className="transcript-scroll"
                ref={body}
                onMouseUp={() => readDrag()}
                onTouchEnd={() => requestAnimationFrame(readDrag)}
                onClick={(e) => {
                  if (readDrag()) return;
                  const i = indexOf(e.target as Node);
                  if (i !== null)
                    select((e.shiftKey || chooseEnd) && selection ? selection.anchor : i, i);
                }}
                onKeyDown={(e) => {
                  const i = indexOf(e.target as Node);
                  if (i === null) return;
                  if (['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(e.key)) {
                    e.stopPropagation();
                    e.preventDefault();
                    const n =
                      e.key === 'ArrowLeft'
                        ? Math.max(0, i - 1)
                        : e.key === 'ArrowRight'
                          ? Math.min(words.length - 1, i + 1)
                          : i;
                    window.getSelection()?.removeAllRanges();
                    select((e.shiftKey || chooseEnd) && selection ? selection.anchor : n, n);
                    body.current?.querySelector<HTMLElement>('[data-word="' + n + '"]')?.focus();
                  }
                }}
              >
                {starts.map((from, k) => {
                  const to = starts[k + 1] ?? words.length;
                  return (
                    <Paragraph
                      key={from}
                      words={words}
                      from={from}
                      to={to}
                      first={selected ? first : -1}
                      last={selected ? last : -1}
                      active={active >= from && active < to ? active : -1}
                      focus={focus >= from && focus < to ? focus : -1}
                      current={currentWord >= from && currentWord < to}
                      marks={marks}
                    />
                  );
                })}
              </div>
              {selected && (
                <div className="passage-editor">
                  <div className="passage-meta">
                    <b>Selected passage</b>
                    <time>
                      {timecode(words[first].start, true)} – {timecode(words[last].end, true)}
                    </time>
                    <button
                      type="button"
                      className="button"
                      aria-pressed={chooseEnd}
                      disabled={busy}
                      onClick={() => setChooseEnd(!chooseEnd)}
                    >
                      {chooseEnd ? 'Click the last word…' : 'Choose end word'}
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      disabled={busy}
                      aria-label="Clear passage selection"
                      onClick={clear}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <textarea
                    aria-label="Passage comment"
                    value={note}
                    disabled={busy}
                    maxLength={5000}
                    rows={2}
                    placeholder="Add a note about these words…"
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <div className="passage-actions">
                    <button
                      className="button"
                      disabled={busy || !note.trim()}
                      onClick={() => post(false)}
                    >
                      <MessageSquare size={14} />
                      Save comment
                    </button>
                    <button className="primary" disabled={busy} onClick={() => post(true)}>
                      <Scissors size={14} />
                      Mark for cut
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="transcript-empty">
              {!result ? (
                'Loading transcript…'
              ) : result.status === 'working' ? (
                'Transcribing audio on this Mac…'
              ) : result.status === 'ready' ? (
                'No speech detected.'
              ) : (
                <>
                  <p>
                    {result.status === 'failed'
                      ? result.error
                      : 'Generate a word-timed transcript from this video’s audio.'}
                  </p>
                  <button className="button" disabled={busy} onClick={generate}>
                    {result.status === 'failed' ? 'Retry transcription' : 'Generate transcript'}
                  </button>
                </>
              )}
            </div>
          )}
          {saved && (
            <p className="transcript-status" role="status">
              {saved}
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
