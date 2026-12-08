import { useEffect, useRef, useState } from 'react';
import { api, setHostToken } from './api';

interface Song {
  id: number;
  title: string;
  artist: string;
  durationS: number;
}

type AddState = 'adding' | 'added' | 'failed';
const ADD_LABEL: Record<AddState | 'idle', string> = {
  idle: 'Add',
  adding: 'Adding…',
  added: 'Added ✓',
  failed: 'Failed',
};

const mmss =(s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function HostPrompt({ onDone }: { onDone: () => void }) {
  const [token, setToken] = useState('');

  return (
    <div className="backdrop" onKeyDown={(e) => e.key === 'Escape' && onDone()}>
      <form
        className="dialog"
        role="dialog"
        aria-labelledby="host-prompt-title"
        onSubmit={(e) => {
          e.preventDefault();
          setHostToken(token);
          onDone();
        }}
      >
        <h2 id="host-prompt-title">Are you the host?</h2>
        <p>Enter the host token to skip and remove songs. Guests can skip this.</p>
        <input
          type="password"
          placeholder="Host token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoFocus
        />
        <div className="actions">
          <button type="button" className="secondary" onClick={onDone}>
            Skip
          </button>
          <button type="submit" disabled={!token.trim()}>
            Continue
          </button>
        </div>
      </form>
    </div>
  );
}

function QueuePanel({ queue, error }: { queue: Song[] | null; error: boolean }) {
  return (
    <section className="queue" aria-label="Queue">
      <h2>
        Queue{queue && <span className="count">{queue.length}</span>}
      </h2>
      {error ? (
        <p className="empty">Couldn’t load the queue</p>
      ) : !queue ? (
        <p className="empty">Loading…</p>
      ) : queue.length === 0 ? (
        <p className="empty">Nothing queued yet</p>
      ) : (
        <ol>
          {queue.map((s, i) => (
            <li key={i} className={i === 0 ? 'now' : undefined}>
              <div>
                <div className="title">{s.title}</div>
                <div className="artist">{s.artist}</div>
              </div>
              <span className="time">{mmss(s.durationS)}</span>
            </li>
          ))}
        </ol>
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

  const setSongAddState = (id: number, state: AddState | undefined) =>
    setAddState(({ [id]: _, ...rest }) => (state ? { ...rest, [id]: state } : rest));

  const addSong = (id: number) => {
    setSongAddState(id, 'adding');
    api('/api/queue', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ songId: id }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => {
        setQueue(d.queue);
        setQueueError(false);
        setSongAddState(id, 'added');
      })
      .catch(() => setSongAddState(id, 'failed'))
      // Put the button back to "Add" after a moment so it can be used again.
      .finally(() => setTimeout(() => setSongAddState(id, undefined), 1500));
  };
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api('/api/queue')
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((d) => setQueue(d.queue))
      .catch(() => setQueueError(true));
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
    <>
      <QueuePanel queue={queue} error={queueError} />
      <main>
        <h1>aux</h1>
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
            return (
              <li key={s.id}>
                <div>
                  <div className="title">{s.title}</div>
                  <div className="artist">{s.artist}</div>
                </div>
                <div className="row-end">
                  <span className="time">{mmss(s.durationS)}</span>
                  <button
                    type="button"
                    className={`add ${state ?? ''}`}
                    disabled={state === 'adding'}
                    onClick={() => addSong(s.id)}
                    aria-label={`Add ${s.title} to the queue`}
                  >
                    {ADD_LABEL[state ?? 'idle']}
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
          onDone={() => {
            setAskHost(false);
            search.current?.focus();
          }}
        />
      )}
    </>
  );
}
