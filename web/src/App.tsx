import { useEffect, useRef, useState } from 'react';
import { api, clearHostToken, loginAsHost, type LoginResult } from './api';

interface Song {
  id: number;
  title: string;
  artist: string;
  durationS: number;
}

type AddState = 'adding' | 'added' | 'failed';
const ADD_LABEL: Record<AddState | 'idle', string> = {
  idle: 'Add to queue',
  adding: 'Adding…',
  added: 'Added',
  failed: 'Couldn’t add, try again',
};

const ICON_PATH: Record<AddState | 'idle', string> = {
  idle: 'M12 5v14M5 12h14', // plus
  adding: 'M12 5v14M5 12h14',
  added: 'M5 12.5l4.5 4.5L19 7.5', // check
  failed: 'M7 7l10 10M17 7L7 17', // cross
};

function AddIcon({ state }: { state: AddState | 'idle' }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={ICON_PATH[state]} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Where the server's player was at `receivedAt` (a performance.now() time). */
interface Playback {
  elapsedS: number;
  rate: number;
  receivedAt: number;
}

/**
 * Song seconds played so far, counted forward locally between server events
 * and re-rendered a few times a second. The server still decides when the
 * song ends; this only draws it.
 */
function useElapsed(song: Song, playback: Playback | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  if (!playback) return 0;
  const sinceEvent = ((performance.now() - playback.receivedAt) / 1000) * playback.rate;
  return Math.min(song.durationS, playback.elapsedS + sinceEvent);
}

function Progress({ song, playback }: { song: Song; playback: Playback | null }) {
  const elapsed = useElapsed(song, playback);
  return (
    <div className="progress" aria-hidden="true">
      <div style={{ width: `${(elapsed / song.durationS) * 100}%` }} />
    </div>
  );
}

function Elapsed({ song, playback }: { song: Song; playback: Playback }) {
  return <>{mmss(useElapsed(song, playback))} / </>;
}

const LOGIN_ERROR: Record<Exclude<LoginResult, 'ok'>, string> = {
  wrong: 'That host token is wrong.',
  unavailable: 'Host login is off: the server has no HOST_PASSWORD set.',
  error: 'Couldn’t reach the server. Try again.',
};

function HostPrompt({ onDone }: { onDone: (isHost: boolean) => void }) {
  const [token, setToken] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onDone(false)}>
      <form
        className="dialog"
        role="dialog"
        aria-labelledby="host-prompt-title"
        onSubmit={async (e) => {
          e.preventDefault();
          setChecking(true);
          setError(null);
          const result = await loginAsHost(token.trim());
          setChecking(false);
          if (result === 'ok') return onDone(true);
          setError(LOGIN_ERROR[result]);
          input.current?.select();
        }}
      >
        <h2 id="host-prompt-title">Are you the host?</h2>
        <p>Enter the host token to skip and remove songs. Guests can skip this.</p>
        <input
          ref={input}
          type="password"
          placeholder="Host token"
          value={token}
          onChange={(e) => {
            setToken(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'host-prompt-error' : undefined}
          autoFocus
        />
        {error && (
          <p id="host-prompt-error" className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="secondary" onClick={() => onDone(false)}>
            Skip
          </button>
          <button type="submit" className="primary" disabled={!token.trim() || checking}>
            {checking ? 'Checking…' : 'Continue'}
          </button>
        </div>
      </form>
    </div>
  );
}

function RemoveIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

interface QueuePanelProps {
  queue: Song[] | null;
  error: boolean;
  /** Set only for the host: shows a remove button on each song. */
  onRemove?: (index: number, song: Song) => void;
  removing: boolean;
  notice: string | null;
  playback: Playback | null;
}

// The first song in the queue is what's playing; the rest is up next.
// Skipping is removing index 0.
function QueuePanel({ queue, error, onRemove, removing, notice, playback }: QueuePanelProps) {
  const [now, ...upNext] = queue ?? [];

  return (
    <section className="queue" aria-label="Queue">
      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}
      {!queue ? (
        <p className="empty">{error ? 'Couldn’t load the queue' : 'Loading…'}</p>
      ) : (
        <>
          <h2>Now playing</h2>
          {now ? (
            <ul className="now-playing">
              <li>
                <div className="info">
                  <div className="title">{now.title}</div>
                  <div className="artist">{now.artist}</div>
                  <Progress song={now} playback={playback} />
                </div>
                <div className="row-end">
                  <span className="time">
                    {playback && <Elapsed song={now} playback={playback} />}
                    {mmss(now.durationS)}
                  </span>
                  {onRemove && (
                    <button
                      type="button"
                      className="skip"
                      disabled={removing}
                      onClick={() => onRemove(0, now)}
                      aria-label={`Skip ${now.title}`}
                    >
                      Skip
                    </button>
                  )}
                </div>
              </li>
            </ul>
          ) : (
            <p className="empty">Nothing playing. Add a song below.</p>
          )}

          <h2>
            Up next{upNext.length > 0 && <span className="count">{upNext.length}</span>}
          </h2>
          {upNext.length > 0 ? (
            <ol className="up-next">
              {upNext.map((s, i) => (
                <li key={i + 1}>
                  <div>
                    <div className="title">{s.title}</div>
                    <div className="artist">{s.artist}</div>
                  </div>
                  <div className="row-end">
                    <span className="time">{mmss(s.durationS)}</span>
                    {onRemove && (
                      <button
                        type="button"
                        className="remove"
                        disabled={removing}
                        onClick={() => onRemove(i + 1, s)}
                        aria-label={`Remove ${s.title} from the queue`}
                        title="Remove from queue"
                      >
                        <RemoveIcon />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <p className="empty">Nothing up next</p>
          )}
        </>
      )}
    </section>
  );
}

export function App() {
  const [askHost, setAskHost] = useState(true);
  const [queue, setQueue] = useState<Song[] | null>(null);
  const [queueError, setQueueError] = useState(false);
  const [q, setQ] = useState('');
  const [songs, setSongs] = useState<Song[]>([]);
  const [addState, setAddState] = useState<Record<number, AddState>>({});
  const [isHost, setIsHost] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [playback, setPlayback] = useState<Playback | null>(null);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  // songId guards against removing the wrong song if the queue moved since
  // this screen last updated. One removal at a time, for the same reason.
  const removeSong = (index: number, song: Song) => {
    setRemoving(true);
    setNotice(null);
    api(`/api/queue/${index}?songId=${song.id}`, { method: 'DELETE' })
      .then((r) => {
        // Success needs nothing here: the new queue arrives on the event stream.
        if (r.ok) return;
        if (r.status === 401) {
          clearHostToken();
          setIsHost(false);
          setNotice('Someone else logged in as host, so you’re a guest now.');
        } else if (r.status === 404 || r.status === 409) {
          setNotice('The queue changed before that went through. Try again.');
        } else {
          setNotice(`Couldn’t remove “${song.title}”. Try again.`);
        }
      })
      .catch(() => setNotice(`Couldn’t remove “${song.title}”. Try again.`))
      .finally(() => setRemoving(false));
  };

  const setSongAddState = (id: number, state: AddState | undefined) =>
    setAddState(({ [id]: _, ...rest }) => (state ? { ...rest, [id]: state } : rest));

  // Why the last add of a song failed, shown under it for a few seconds:
  // the server's own message for the 2-song cap or a duplicate.
  const [addError, setAddError] = useState<Record<number, string>>({});
  const setSongAddError = (id: number, message: string | undefined) =>
    setAddError(({ [id]: _, ...rest }) => (message ? { ...rest, [id]: message } : rest));

  const addSong = (id: number) => {
    setSongAddState(id, 'adding');
    setSongAddError(id, undefined);
    const fail = (message: string) => {
      setSongAddState(id, 'failed');
      setSongAddError(id, message);
      setTimeout(() => setSongAddError(id, undefined), 4000);
    };
    api('/api/queue', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songId: id }),
    })
      // The queue itself arrives on the event stream. Applying this response
      // too could overwrite a newer queue with an older one.
      .then(async (r) => {
        if (r.ok) return setSongAddState(id, 'added');
        const body = await r.json().catch(() => null);
        fail(body?.error ?? 'Couldn’t add that song. Try again.');
      })
      .catch(() => fail('Couldn’t reach the server. Try again.'))
      // Put the button back to "Add" after a moment so it can be used again.
      .finally(() => setTimeout(() => setSongAddState(id, undefined), 1500));
  };

  const queuedIds = new Set(queue?.map((s) => s.id));
  const search = useRef<HTMLInputElement>(null);

  // The event stream is the only source of queue state: it sends the full
  // queue on connect and after every change, and EventSource reconnects itself.
  useEffect(() => {
    const events = new EventSource('/api/queue/events');
    events.addEventListener('queue', (e) => {
      const data = JSON.parse(e.data);
      setQueue(data.queue);
      setPlayback(data.playback ? { ...data.playback, receivedAt: performance.now() } : null);
      setQueueError(false);
    });
    events.onerror = () => setQueueError(true);
    return () => events.close();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api(`/api/songs?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => setSongs(d.songs))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  return (
    <div className="page">
      <header>
        <h1>aux</h1>
        {isHost && <span className="host-badge">Host</span>}
      </header>
      <QueuePanel
        queue={queue}
        error={queueError}
        onRemove={isHost ? removeSong : undefined}
        removing={removing}
        notice={notice}
        playback={playback}
      />
      <main>
        <h2>Add a song</h2>
        <input
          ref={search}
          type="search"
          placeholder="Search songs, artists, albums"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <ul>
          {songs.map((s) => {
            const state = addState[s.id];
            // Already queued: the server would refuse it as a duplicate, so
            // show a check and don't offer the button.
            const queued = !state && queuedIds.has(s.id);
            const error = addError[s.id];
            return (
              <li key={s.id}>
                <div>
                  <div className="title">{s.title}</div>
                  <div className="artist">{s.artist}</div>
                  {error && (
                    <div className="add-error" id={`add-error-${s.id}`} role="alert">
                      {error}
                    </div>
                  )}
                </div>
                <div className="row-end">
                  <span className="time">{mmss(s.durationS)}</span>
                  <button
                    type="button"
                    className={`add ${queued ? 'queued' : (state ?? '')}`}
                    disabled={state === 'adding' || queued}
                    onClick={() => addSong(s.id)}
                    aria-label={`Add ${s.title} to the queue`}
                    aria-describedby={error ? `add-error-${s.id}` : undefined}
                    title={queued ? 'Already in the queue' : ADD_LABEL[state ?? 'idle']}
                  >
                    <AddIcon state={queued ? 'added' : (state ?? 'idle')} />
                  </button>
                </div>
              </li>
            );
          })}
          {songs.length === 0 && <li className="empty">No results</li>}
        </ul>
      </main>
      {askHost && (
        <HostPrompt
          onDone={(host) => {
            setIsHost(host);
            setAskHost(false);
            search.current?.focus();
          }}
        />
      )}
    </div>
  );
}
