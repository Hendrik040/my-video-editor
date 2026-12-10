import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Film,
  Plus,
  FolderOpen,
  Upload,
  Download,
  ChevronRight,
  Monitor,
  CircleHelp,
  X,
  HardDrive,
  Check,
  LoaderCircle,
  Layers,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { Player } from './Player';
import { Comments } from './Comments';
import { Transcript } from './Transcript';
import {
  api,
  savedName,
  timecode,
  type Asset,
  type Comment,
  type Project,
  type DrawingDraft,
} from './types';
export default function App() {
  const [projects, setProjects] = useState<Project[]>([]),
    [projectId, setProjectId] = useState(''),
    [assetId, setAssetId] = useState(new URLSearchParams(location.search).get('cut') || '');
  const [comments, setComments] = useState<Comment[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [modal, setModal] = useState<'project' | 'upload' | 'help' | 'profile' | null>(null),
    [author, setAuthor] = useState(savedName),
    [time, setTime] = useState(0);
  const [anchor, setAnchor] = useState<{ time: number; token: number } | null>(null),
    [seekTarget, setSeekTarget] = useState<{ time: number; token: number } | null>(null);
  const [search, setSearch] = useState('');
  const [recordingFilter, setRecordingFilter] = useState('all');
  const [drawingDraft, setDrawingDraft] = useState<(DrawingDraft & { assetId: string }) | null>(
    null,
  );
  const [selectedCommentId, setSelectedCommentId] = useState<string | null>(null);
  const [savingAssetId, setSavingAssetId] = useState<string | null>(null);
  const [uploadVersionOf, setUploadVersionOf] = useState('');
  const activeId = useRef(assetId);
  activeId.current = assetId;
  const project =
    projects.find((p) => p.id === projectId) ||
    projects.find((p) => p.assets.some((a) => a.id === assetId)) ||
    projects[0];
  const asset =
    project?.assets.find((a) => a.id === assetId) ||
    (project?.assets.some((a) => a.sourcePath)
      ? project.assets[0]
      : project?.assets.find((a) => /waterfront/i.test(a.title)) || project?.assets.at(-1));
  const isRecordings = project?.assets.some((a) => a.sourcePath) || false;
  const isSections = project?.assets.some((a) => a.sourceIn != null) || false;
  const visibleAssets = (project?.assets || []).filter(
    (a) =>
      `${a.title} ${a.description}`.toLowerCase().includes(search.toLowerCase()) &&
      (recordingFilter === 'all' ||
        (recordingFilter === 'keep' ? (a.keepCount || 0) > 0 : a.commentCount === 0)),
  );
  useEffect(() => {
    setSearch('');
    setRecordingFilter('all');
  }, [project?.id]);
  const stacks = groupStacks(visibleAssets);
  const stackCount = new Set((project?.assets || []).map((a) => a.stackId || a.id)).size;
  const currentStackId = asset ? asset.stackId || asset.id : '';
  const currentStack = (project?.assets || [])
    .filter((a) => (a.stackId || a.id) === currentStackId)
    .sort((a, b) => b.version - a.version);
  const recordingIndex = project?.assets.findIndex((a) => a.id === asset?.id) ?? -1;
  activeId.current = asset?.id || '';
  async function loadLibrary() {
    const data = await api<Project[]>('/library');
    setProjects(data);
    return data;
  }
  useEffect(() => {
    loadLibrary()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (!asset) return;
    setComments([]);
    setTime(0);
    setAnchor(null);
    setSelectedCommentId(null);
    try {
      const draft = JSON.parse(localStorage.getItem(`cutroom-drawing-${asset.id}`) || 'null');
      setDrawingDraft(
        draft &&
          Number.isFinite(draft.time) &&
          draft.time >= 0 &&
          draft.time <= asset.duration &&
          Array.isArray(draft.drawings)
          ? { ...draft, assetId: asset.id }
          : null,
      );
    } catch {
      setDrawingDraft(null);
    }
    setError('');
    const controller = new AbortController();
    api<Comment[]>(`/assets/${asset.id}/comments`, { signal: controller.signal })
      .then(setComments)
      .catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    const params = new URLSearchParams(location.search);
    setSeekTarget({
      time: params.get('cut') === asset.id ? Math.max(0, Number(params.get('t')) || 0) : 0,
      token: Date.now(),
    });
    return () => controller.abort();
  }, [asset?.id]);
  useEffect(() => {
    const back = () => {
      const params = new URLSearchParams(location.search);
      setProjectId('');
      setAssetId(params.get('cut') || '');
      setSeekTarget({ time: Number(params.get('t')) || 0, token: Date.now() });
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') refresh().catch(() => {});
    };
    window.addEventListener('focus', update);
    const interval = window.setInterval(update, 15000);
    return () => {
      window.removeEventListener('focus', update);
      clearInterval(interval);
    };
  }, [asset?.id]);
  const capture = useCallback((at: number) => {
    setSelectedCommentId(null);
    setAnchor({ time: at, token: Date.now() });
  }, []);
  function updateDrawing(draft: DrawingDraft | null) {
    if (!asset) return;
    if (activeId.current === asset.id)
      setDrawingDraft(draft ? { ...draft, assetId: asset.id } : null);
    try {
      const key = `cutroom-drawing-${asset.id}`;
      if (draft?.drawings.length) localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
    } catch {}
  }
  function showComment(comment: Comment) {
    setSelectedCommentId(comment.id);
    seek(comment.time);
  }
  function selectAsset(a: Asset) {
    setAssetId(a.id);
    setProjectId(a.projectId);
    const url = new URL(location.href);
    url.searchParams.set('cut', a.id);
    url.searchParams.delete('t');
    history.pushState({}, '', url);
    if (a.sourcePath) window.scrollTo({ top: 0, behavior: 'instant' });
  }
  async function refresh() {
    const id = asset?.id;
    const [data, cs] = await Promise.all([
      api<Project[]>('/library'),
      id ? api<Comment[]>(`/assets/${id}/comments`) : Promise.resolve([]),
    ]);
    setProjects(data);
    if (activeId.current === id) setComments(cs);
  }
  function seek(at: number) {
    document.querySelector('video')?.pause();
    setSeekTarget({ time: at, token: Date.now() });
  }
  async function status(value: string) {
    if (!asset) return;
    try {
      await api(`/assets/${asset.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: value }),
      });
      await loadLibrary();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="studio">
      <aside className="project-rail">
        <a className="wordmark" href="/" aria-label="Cutroom home">
          <span className="brand-symbol">
            <Film size={21} />
          </span>
          cutroom<span className="brand-dot">.</span>
        </a>
        <div className="rail-label">
          <span>Workspace</span>
          <button
            className="icon-button"
            onClick={() => setModal('project')}
            title="New project"
            aria-label="New project"
          >
            <Plus size={17} />
          </button>
        </div>
        <nav aria-label="Projects">
          {projects.map((p) => (
            <button
              key={p.id}
              className={`project-link ${p.id === project?.id ? 'active' : ''}`}
              onClick={() => {
                setProjectId(p.id);
                setAssetId('');
                history.pushState({}, '', '/');
              }}
            >
              <FolderOpen size={17} />
              <span>{p.name}</span>
              <small>{p.assets.length}</small>
            </button>
          ))}
        </nav>
        <button className="new-project" onClick={() => setModal('project')}>
          <Plus size={15} />
          New project
        </button>
        <div className="rail-bottom">
          <div>
            <HardDrive size={14} />
            <span>On this Mac</span>
            <i />
          </div>
          <button onClick={() => setModal('help')}>
            <CircleHelp size={16} />
            Studio guide
          </button>
          <button className="profile-button" onClick={() => setModal('profile')}>
            <span className="avatar">{author.slice(0, 2).toUpperCase()}</span>
            <span>
              {author}
              <small>Reviewer</small>
            </span>
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Studio</span>
            <ChevronRight size={13} />
            <strong>{project?.name || 'Your projects'}</strong>
          </div>
          <div className="header-actions">
            {project && (
              <a className="button export-button" href={`/api/projects/${project.id}/feedback`}>
                <Download size={15} />
                Export feedback
              </a>
            )}
            <button
              className="primary upload-button"
              onClick={() => {
                setUploadVersionOf('');
                setModal(project ? 'upload' : 'project');
              }}
            >
              <Plus size={16} />
              Add video
            </button>
          </div>
        </header>
        {error && (
          <div className="global-error" role="alert">
            {error}
            <button
              onClick={() => {
                setError('');
                refresh().catch((e) => setError(e.message));
              }}
            >
              Retry
            </button>
          </div>
        )}
        {loading ? (
          <div className="workspace-empty">
            <LoaderCircle className="spin" size={32} />
            <h1>Opening the studio…</h1>
          </div>
        ) : !asset ? (
          <div className="workspace-empty">
            <Film size={42} />
            <h1>{project ? 'Ready for a first cut.' : 'A home for your next cut.'}</h1>
            <p>
              Add a video to review it, pin feedback to a moment, and keep your revisions together.
            </p>
            <button
              className="primary"
              onClick={() => {
                setUploadVersionOf('');
                setModal(project ? 'upload' : 'project');
              }}
            >
              {project ? 'Add a video' : 'Create a project'}
            </button>
          </div>
        ) : (
          <div className="review-layout">
            <main className="screening-room">
              <div className="cut-heading">
                <div>
                  <h1>{asset.title}</h1>
                  <p>{asset.description || 'A new cut, ready for your feedback.'}</p>
                </div>
                <select
                  className={`status-select ${asset.status}`}
                  aria-label="Review status"
                  value={asset.status}
                  onChange={(e) => status(e.target.value)}
                >
                  <option value="review">Needs review</option>
                  <option value="changes">Changes requested</option>
                  <option value="approved">Approved</option>
                </select>
              </div>
              {currentStack.length > 1 && (
                <VersionSwitcher
                  versions={currentStack}
                  current={asset}
                  onSelect={selectAsset}
                  onAddVersion={() => {
                    setUploadVersionOf(currentStack[0]?.id || asset.id);
                    setModal('upload');
                  }}
                />
              )}
              <Player
                key={asset.id}
                asset={asset}
                comments={comments}
                onComment={capture}
                onTime={setTime}
                seekTarget={seekTarget}
                drawingDraft={drawingDraft?.assetId === asset.id ? drawingDraft : null}
                onDrawingChange={updateDrawing}
                activeComment={comments.find((c) => c.id === selectedCommentId) || null}
                onShowComment={showComment}
                saving={savingAssetId === asset.id}
              />
              <div className="video-footnote">
                <span>
                  <Monitor size={13} />
                  {asset.width} × {asset.height}
                  {asset.sourcePath ? ' preview' : ''}
                  <span className="small-divider" />
                  {asset.fps.toFixed(2)} fps
                </span>
                <span>
                  Space to play
                  <span className="small-divider" />C to comment
                </span>
              </div>
              <Transcript
                key={'transcript-' + asset.id}
                asset={asset}
                author={author}
                time={time}
                comments={comments}
                onSeek={seek}
                onRefresh={refresh}
              />
              {asset.sourcePath && project && (
                <div className="recording-navigation">
                  <button
                    disabled={recordingIndex <= 0}
                    onClick={() => selectAsset(project.assets[recordingIndex - 1])}
                  >
                    Previous {isSections ? 'snippet' : 'recording'}
                  </button>
                  <span>
                    {recordingIndex + 1} of {project.assets.length}
                  </span>
                  <button
                    disabled={recordingIndex >= project.assets.length - 1}
                    onClick={() => selectAsset(project.assets[recordingIndex + 1])}
                  >
                    Next {isSections ? 'snippet' : 'recording'}
                  </button>
                </div>
              )}
              {asset.sourcePath && (
                <div className="source-links">
                  <span>
                    {asset.sourceIn == null
                      ? 'Full recording · original audio · original timecodes'
                      : `Section ${timecode(asset.sourceIn, true)}–${timecode(asset.sourceOut!, true)} · Original time ${timecode(asset.sourceIn + time, true)}`}
                  </span>
                  <a href={`/api/assets/${asset.id}/source`}>Download original MP4</a>
                  {asset.cameraProxyPath && (
                    <a href={`/api/assets/${asset.id}/source?format=camera`}>Download camera LRF</a>
                  )}
                </div>
              )}
              <section className="versions">
                <div className="versions-heading">
                  <h2>
                    {isSections
                      ? 'All section snippets'
                      : isRecordings
                        ? 'All recordings'
                        : 'All cuts'}{' '}
                    <span>{stackCount}</span>
                  </h2>
                  <span>
                    {isRecordings ? 'Flag good moments with Keep this' : 'Choose a cut to review'}
                  </span>
                </div>
                {isRecordings && (
                  <div className="library-controls">
                    <input
                      type="search"
                      aria-label="Find a recording"
                      placeholder={
                        isSections
                          ? 'Find a take or recommended pick…'
                          : 'Find a take, filename or date…'
                      }
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    <select
                      aria-label="Filter recordings"
                      value={recordingFilter}
                      onChange={(e) => setRecordingFilter(e.target.value)}
                    >
                      <option value="all">{isSections ? 'All snippets' : 'All recordings'}</option>
                      <option value="keep">With keep flags</option>
                      <option value="unreviewed">No feedback yet</option>
                    </select>
                    <span>
                      {visibleAssets.length} of {project?.assets.length}
                    </span>
                  </div>
                )}
                <div
                  className={`cut-strip ${isRecordings ? 'library-grid' : ''}`}
                  role="list"
                  aria-label={isRecordings ? 'Available recordings' : 'Available cuts'}
                >
                  {stacks.map((stack) => {
                    const top = stack[stack.length - 1];
                    const shown = stack.find((v) => v.id === asset.id) || top;
                    const inStack = stack.some((v) => v.id === asset.id);
                    const stacked = stack.length > 1;
                    return (
                      <div role="listitem" key={top.stackId || top.id}>
                        <button
                          className={`cut-card ${inStack ? 'selected' : ''}`}
                          onClick={() => selectAsset(top)}
                          aria-pressed={inStack}
                        >
                          <div className="cut-thumbnail">
                            <img src={`/api/assets/${shown.id}/thumbnail`} alt="" loading="lazy" />
                            <span className="cut-duration">
                              {timecode(top.duration, top.duration < 1)}
                            </span>
                            {stacked && (
                              <span className="version-badge">
                                <Layers size={11} />V{top.version}
                              </span>
                            )}
                            {inStack && (
                              <span className="viewing">
                                <Check size={12} />
                                Viewing
                              </span>
                            )}
                          </div>
                          <b>{top.title}</b>
                          <span className="cut-meta">
                            <i className={top.status} />
                            {stacked
                              ? `${stack.length} versions`
                              : top.sourcePath && top.keepCount
                                ? `${top.keepCount} keep ${top.keepCount === 1 ? 'flag' : 'flags'}`
                                : top.openCount
                                  ? `${top.openCount} open ${top.openCount === 1 ? 'note' : 'notes'}`
                                  : top.status === 'approved'
                                    ? 'Approved'
                                    : 'Ready for review'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
                {isRecordings && !visibleAssets.length && (
                  <p className="no-recordings">No recordings match this search or filter.</p>
                )}
              </section>
            </main>
            <Comments
              key={asset.id}
              asset={asset}
              comments={comments}
              author={author}
              time={time}
              anchor={anchor}
              onSeek={seek}
              onRefresh={refresh}
              onPause={() => document.querySelector('video')?.pause()}
              drawingDraft={drawingDraft?.assetId === asset.id ? drawingDraft : null}
              onClearDrawing={() => updateDrawing(null)}
              onShowComment={showComment}
              onSavingChange={(busy) =>
                setSavingAssetId((current) =>
                  busy ? asset.id : current === asset.id ? null : current,
                )
              }
            />
          </div>
        )}
      </div>
      {modal === 'project' && (
        <ProjectDialog
          onClose={() => setModal(null)}
          onCreated={async (p) => {
            await loadLibrary();
            setProjectId(p.id);
            setAssetId('');
            setModal('upload');
          }}
        />
      )}
      {modal === 'upload' && project && (
        <UploadDialog
          project={project}
          initialVersionOf={uploadVersionOf}
          onClose={() => {
            setUploadVersionOf('');
            setModal(null);
          }}
          onAdded={async (a) => {
            await loadLibrary();
            selectAsset(a);
            setUploadVersionOf('');
            setModal(null);
          }}
        />
      )}
      {modal === 'profile' && (
        <ProfileDialog
          author={author}
          onClose={() => setModal(null)}
          onSave={(name) => {
            setAuthor(name);
            try {
              localStorage.setItem('cutroom-reviewer', name);
            } catch {}
            setModal(null);
          }}
        />
      )}
      {modal === 'help' && (
        <Modal title="Your review studio" onClose={() => setModal(null)}>
          <div className="guide">
            <p>
              Choose a cut, pause on a moment, and leave feedback. Every note belongs to that
              specific cut.
            </p>
            <dl>
              <dt>Space</dt>
              <dd>Play or pause</dd>
              <dt>← / →</dt>
              <dd>Move 5 seconds</dd>
              <dt>Shift + ← / →</dt>
              <dd>Move one frame</dd>
              <dt>C</dt>
              <dd>Pause and start a comment</dd>
              <dt>Enter</dt>
              <dd>Post your comment</dd>
              <dt>Shift + Enter</dt>
              <dd>Add a new line</dd>
            </dl>
            <p>
              <b>Keep this</b> marks what should stay. <b>Change</b> flags what needs another pass.
              Use a time range for longer sections, and click any timestamp to jump back.
            </p>
            <p>
              Comments save automatically when posted. Export feedback to share with your editor, or
              ask Codex to read this studio’s feedback file. New cuts keep the older comments
              intact.
            </p>
            <p className="subtle">
              This studio runs on this Mac. Moment links work while it’s running here; they are not
              public review links.
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
function groupStacks(assets: Asset[]): Asset[][] {
  const order: string[] = [];
  const groups = new Map<string, Asset[]>();
  for (const a of assets) {
    const key = a.stackId || a.id;
    if (!groups.has(key)) {
      groups.set(key, []);
      order.push(key);
    }
    groups.get(key)!.push(a);
  }
  return order.map((key) =>
    groups
      .get(key)!
      .slice()
      .sort((x, y) => x.version - y.version),
  );
}
function VersionSwitcher({
  versions,
  current,
  onSelect,
  onAddVersion,
}: {
  versions: Asset[];
  current: Asset;
  onSelect: (a: Asset) => void;
  onAddVersion: () => void;
}) {
  const index = versions.findIndex((v) => v.id === current.id);
  const step = (delta: number) => {
    const next = versions[index + delta];
    if (next) onSelect(next);
  };
  return (
    <div className="version-switcher" aria-label="Versions">
      <div className="version-switcher-head">
        <Layers size={14} />
        <span>Versions</span>
        <small>{versions.length}</small>
        <div className="version-steppers">
          <button
            type="button"
            aria-label="Newer version"
            disabled={index <= 0}
            onClick={() => step(-1)}
          >
            <ChevronUp size={15} />
          </button>
          <button
            type="button"
            aria-label="Older version"
            disabled={index < 0 || index >= versions.length - 1}
            onClick={() => step(1)}
          >
            <ChevronDown size={15} />
          </button>
        </div>
      </div>
      <div className="version-list" role="listbox" aria-label="Choose a version">
        {versions.map((v) => (
          <button
            key={v.id}
            type="button"
            role="option"
            aria-selected={v.id === current.id}
            className={`version-chip ${v.id === current.id ? 'active' : ''}`}
            onClick={() => onSelect(v)}
          >
            <span className="version-tag">V{v.version}</span>
            <span className="version-chip-main">
              <b>{v.title}</b>
              <small>
                {new Date(v.createdAt).toLocaleDateString(undefined, {
                  month: 'short',
                  day: 'numeric',
                })}
                {v.openCount
                  ? ` · ${v.openCount} open`
                  : v.status === 'approved'
                    ? ' · Approved'
                    : ''}
              </small>
            </span>
            {v.id === current.id && <Check size={13} />}
          </button>
        ))}
      </div>
      <button type="button" className="add-version-button" onClick={onAddVersion}>
        <Plus size={13} /> Add new version
      </button>
    </div>
  );
}
function Modal({
  title,
  onClose,
  children,
  busy = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close dialog">
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
function ProjectDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (p: Project) => Promise<void>;
}) {
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <Modal title="New project" onClose={onClose} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onCreated(
              await api<Project>('/projects', {
                method: 'POST',
                body: JSON.stringify({ name, description }),
              }),
            );
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        <label>
          Project name
          <input
            autoFocus
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Product launch"
          />
        </label>
        <label>
          Description <span>Optional</span>
          <textarea
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="button" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="primary" disabled={busy || !name.trim()}>
            {busy ? 'Creating…' : 'Create project'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function ProfileDialog({
  author,
  onSave,
  onClose,
}: {
  author: string;
  onSave: (name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(author);
  return (
    <Modal title="Reviewer name" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSave(name.trim());
        }}
      >
        <label>
          Your name
          <input
            autoFocus
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <p className="subtle">This name appears on new comments and replies.</p>
        <footer>
          <button className="primary" disabled={!name.trim()}>
            Save name
          </button>
        </footer>
      </form>
    </Modal>
  );
}
function UploadDialog({
  project,
  initialVersionOf = '',
  onClose,
  onAdded,
}: {
  project: Project;
  initialVersionOf?: string;
  onClose: () => void;
  onAdded: (a: Asset) => Promise<void>;
}) {
  const versionTargets = groupStacks(project.assets).map((s) => s[s.length - 1]);
  const [mode, setMode] = useState<'file' | 'path'>('file'),
    [file, setFile] = useState<File | null>(null),
    [path, setPath] = useState(''),
    [title, setTitle] = useState(''),
    [description, setDescription] = useState(''),
    [versionOf, setVersionOf] = useState(initialVersionOf),
    [busy, setBusy] = useState(false),
    [progress, setProgress] = useState(0),
    [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      let asset: Asset;
      if (mode === 'path')
        asset = await api<Asset>(`/projects/${project.id}/import`, {
          method: 'POST',
          body: JSON.stringify({ path, title, description, versionOf: versionOf || undefined }),
        });
      else {
        const data = new FormData();
        data.append('video', file!);
        data.append('title', title);
        data.append('description', description);
        if (versionOf) data.append('versionOf', versionOf);
        asset = await new Promise<Asset>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `/api/projects/${project.id}/upload`);
          xhr.upload.onprogress = (e) => {
            if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
          };
          xhr.onload = () => {
            try {
              const body = JSON.parse(xhr.responseText);
              xhr.status >= 200 && xhr.status < 300
                ? resolve(body)
                : reject(new Error(body.error || 'Upload failed.'));
            } catch {
              reject(new Error('The studio did not respond to the upload.'));
            }
          };
          xhr.onerror = () => reject(new Error('Upload interrupted. Please try again.'));
          xhr.send(data);
        });
      }
      await onAdded(asset);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function choose(f: File | undefined) {
    if (f) {
      setFile(f);
      if (!title) setTitle(f.name.replace(/\.[^.]+$/, ''));
    }
  }
  return (
    <Modal title="Add a video" onClose={onClose} busy={busy}>
      <form onSubmit={submit}>
        <p className="subtle">
          Add a new cut to {project.name}. Existing cuts and feedback stay in place.
        </p>
        {versionTargets.length > 0 && (
          <label>
            Add as
            <select
              aria-label="Add as a new cut or a version"
              value={versionOf}
              disabled={busy}
              onChange={(e) => setVersionOf(e.target.value)}
            >
              <option value="">New cut (its own version stack)</option>
              {versionTargets.map((target) => (
                <option key={target.id} value={target.id}>
                  New version of {target.title} (currently V{target.version})
                </option>
              ))}
            </select>
            <small>
              A new version stacks onto an existing cut, like Frame.io. Switch between versions on
              the player; each keeps its own comments.
            </small>
          </label>
        )}
        <div className="import-tabs">
          <button
            type="button"
            className={mode === 'file' ? 'active' : ''}
            onClick={() => setMode('file')}
            disabled={busy}
          >
            Choose file
          </button>
          <button
            type="button"
            className={mode === 'path' ? 'active' : ''}
            onClick={() => setMode('path')}
            disabled={busy}
          >
            Link local file
          </button>
        </div>
        {mode === 'file' ? (
          <>
            <input
              ref={input}
              className="sr-only"
              type="file"
              accept=".mp4,.m4v,.mov,.webm"
              aria-label="Choose video file"
              onChange={(e) => choose(e.target.files?.[0])}
            />
            <button
              type="button"
              className="dropzone"
              disabled={busy}
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (!busy) choose(e.dataTransfer.files[0]);
              }}
            >
              <Upload size={25} />
              <b>{file ? file.name : 'Drop a video here, or browse'}</b>
              <span>
                {file
                  ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
                  : 'H.264 MP4 recommended · up to 8 GB'}
              </span>
            </button>
          </>
        ) : (
          <label>
            Full video path
            <input
              autoFocus
              required
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="/Users/you/Movies/next-cut.mp4"
            />
            <small>Links the file in place without making a second copy.</small>
          </label>
        )}
        <label>
          Cut title
          <input
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 07 — Tighter opening"
          />
        </label>
        <label>
          What changed? <span>Optional</span>
          <textarea
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="A short note about this version"
          />
        </label>
        {busy && (
          <div className="upload-progress" role="status">
            <LoaderCircle size={16} className="spin" />
            {mode === 'file' && progress < 100
              ? `Copying video… ${progress}%`
              : 'Preparing your video…'}
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <footer>
          <button type="button" className="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || (mode === 'file' ? !file : !path.trim())}>
            {busy ? 'Adding…' : 'Add video'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
