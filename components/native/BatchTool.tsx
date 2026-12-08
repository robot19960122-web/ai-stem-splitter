'use client';

import {useEffect, useRef, useState} from 'react';
import {Zip, ZipPassThrough} from 'fflate';
import {parts, readSong, wav, type Stereo} from '../../lib/stem-audio';
import {separate} from '../../lib/stem-separation';

type Song = {file: File; state: 'queued' | 'running' | 'failed' | 'complete'; stems?: Stereo[]; error?: string};
type Grant = {grant: string; expires: number};
type Batch = {id: string; count: number; open?: Grant};

async function authorize(batch: Batch, action: 'open' | 'export', signal: AbortSignal, completed?: number): Promise<Grant> {
  const response = await fetch('/api/batch/grant', {
    method: 'POST', credentials: 'same-origin', signal,
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action, batch_id: batch.id, song_count: batch.count, ...(action === 'export' && {completed_count: completed, grant: batch.open?.grant})}),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 422) throw new Error('This batch exceeds your plan’s song limit. Start a smaller batch.');
    if (response.status === 401 || response.status === 403 || response.status === 503) throw new Error('Batch access is not available for this session. You can still split and export one song for free.');
    throw new Error('Could not authorize the batch. Try again.');
  }
  const expires = Date.parse(body.expires_at);
  if (body.batch_id !== batch.id || body.purpose !== action || body.song_count !== batch.count || typeof body.grant !== 'string' || !body.grant || !(expires > Date.now())) {
    throw new Error('The batch authorization was incomplete or expired. Try again.');
  }
  return {grant: body.grant, expires};
}

export default function BatchTool() {
  const [selected, setSelected] = useState<File[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const batch = useRef<Batch | null>(null);
  const job = useRef<AbortController | null>(null);
  const downloads = useRef(new Map<string, number>());
  useEffect(() => {
    const urls = downloads.current;
    return () => {
      job.current?.abort();
      for (const [url, timer] of urls) { window.clearTimeout(timer); URL.revokeObjectURL(url); }
      urls.clear();
    };
  }, []);

  function add() {
    if (job.current || !selected.length) return;
    batch.current = null;
    setSongs(selected.map(file => ({file, state: 'queued'})));
    setSelected([]); setError(''); setStatus(''); setProgress(0);
  }
  function update(index: number, song: Song) { setSongs(list => list.map((row, i) => i === index ? song : row)); }
  async function act(work: (signal: AbortSignal) => Promise<void>) {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true); setError('');
    try { await work(controller.signal); }
    catch (failure) { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not finish the batch. Try again.'); }
    finally { job.current = null; if (!controller.signal.aborted) { setBusy(false); setStatus(''); } }
  }
  async function run(indices: number[]) {
    if (!indices.length) { setError('Choose and add songs first.'); return; }
    await act(async signal => {
      const session = batch.current ??= {id: crypto.randomUUID(), count: songs.length};
      for (const index of indices) {
        signal.throwIfAborted();
        if (!session.open || session.open.expires <= Date.now()) {
          setStatus('Checking batch access');
          session.open = await authorize(session, 'open', signal);
        }
        const {file} = songs[index];
        update(index, {file, state: 'running'});
        setStatus(`Decoding song ${index + 1} of ${session.count}`); setProgress(0);
        try {
          const audio = await readSong(file).catch(() => { throw new Error('Could not read this recording.'); });
          const stems = await separate(audio, signal, (processing, fraction) => {
            setStatus(`${processing ? 'Separating' : 'Loading model for'} song ${index + 1} of ${session.count}`);
            setProgress(processing ? .25 + .75 * fraction : .25 * fraction);
          });
          signal.throwIfAborted();
          update(index, {file, state: 'complete', stems});
        } catch (failure) {
          if (signal.aborted) return;
          update(index, {file, state: 'failed', error: failure instanceof Error ? failure.message : 'Separation failed.'});
        }
      }
    });
  }
  const complete = songs.filter(song => song.state === 'complete').length;
  async function save() {
    const session = batch.current;
    if (!session || !complete) return;
    await act(async signal => {
      setStatus('Checking export access');
      if (!session.open || session.open.expires <= Date.now()) session.open = await authorize(session, 'open', signal);
      const permission = await authorize(session, 'export', signal, complete);
      setStatus('Packing completed songs');
      const chunks: BlobPart[] = [];
      let archiveError: Error | null = null;
      const zip = new Zip((failure, bytes) => {
        if (failure) archiveError = failure;
        else chunks.push(new Uint8Array(bytes));
      });
      try {
        for (const [index, song] of songs.entries()) {
          if (!song.stems) continue;
          const name = song.file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._ -]/gu, '_').trim().slice(0, 100) || 'song';
          for (const [i, stem] of song.stems.entries()) {
            await new Promise<void>(resolve => window.setTimeout(resolve, 0));
            signal.throwIfAborted();
            const entry = new ZipPassThrough(`${index + 1}-${name}/${parts[i]}.wav`);
            zip.add(entry);
            entry.push(wav(stem), true);
          }
        }
        zip.end();
        if (archiveError) throw archiveError;
      } catch (failure) { zip.terminate(); throw failure; }
      if (permission.expires <= Date.now()) throw new Error('Export access expired while packing. Try exporting again.');
      const url = URL.createObjectURL(new Blob(chunks, {type: 'application/zip'}));
      const link = document.createElement('a'); link.href = url; link.download = 'song-stems.zip';
      document.body.append(link); link.click(); link.remove();
      downloads.current.set(url, window.setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 30000));
    });
  }

  return <details id="batch-tool" className="stem-tool" data-capability="batch-songs" data-operation="set-archive" aria-busy={busy}>
    <summary>Split queued songs</summary>
    <p>Batch access is coming soon. The single-song splitter is free without an account.</p>
    <label className="stem-drop">Choose songs for this batch
      <input type="file" name="songs" data-tool-input="songs" multiple accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg" disabled={busy} onChange={e => { setSelected(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = ''; }}/>
      {selected.length > 0 && <span>{selected.length} songs selected</span>}
    </label>
    <div className="stem-actions">
      <button type="button" disabled={busy || !selected.length} onClick={add}>{songs.length ? 'Replace batch with selected songs' : 'Add selected songs to batch'}</button>
      <button type="button" data-tool-primary className="stem-run" disabled={busy || (songs.length > 0 && !songs.some(song => song.state === 'queued'))} onClick={() => void run(songs.flatMap((song, i) => song.state === 'queued' ? [i] : []))}>Split queued songs</button>
    </div>
    {status && <p role="status">{status}</p>}
    {busy && songs.some(song => song.state === 'running') && <progress value={progress} max={1} className="stem-progress" aria-label="Current song progress"/>}
    {error && <p role="alert" className="stem-error">{error}</p>}
    {songs.length > 0 && <div data-batch data-state={busy ? 'working' : complete === songs.length ? 'complete' : 'queued'}>
      <ul className="stem-lanes">{songs.map((song, i) => <li key={i} data-song-state={song.state} className="stem-status">
        <strong>{song.file.name}</strong> <span>{song.error ?? song.state}</span>
        {song.state === 'failed' && <button type="button" disabled={busy} aria-label={`Retry ${song.file.name}`} onClick={() => void run([i])}>Retry</button>}
      </li>)}</ul>
      {complete > 0 && <button data-tool-output type="button" disabled={busy} onClick={() => void save()}>Export completed songs as ZIP</button>}
    </div>}
  </details>;
}
