import { useEffect, useState } from 'react';

interface Song {
  id: number;
  title: string;
  artist: string;
  durationS: number;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function App() {
  const [q, setQ] = useState('');
  const [songs, setSongs] = useState<Song[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/songs?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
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
    <main>
      <h1>aux</h1>
      <input
        type="search"
        placeholder="Search songs, artists, albums"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoFocus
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
  );
}
