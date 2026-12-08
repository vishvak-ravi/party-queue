import { useEffect, useRef, useState } from 'react';
import { api, setHostToken } from './api';

interface Song {
  id: number;
  title: string;
  artist: string;
  durationS: number;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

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
          {songs.map((s) => (
            <li key={s.id}>
              <div>
                <div className="title">{s.title}</div>
                <div className="artist">{s.artist}</div>
              </div>
              <span className="time">{mmss(s.durationS)}</span>
            </li>
          ))}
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
