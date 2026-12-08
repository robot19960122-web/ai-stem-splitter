'use client';

import {useEffect, useRef, useState} from 'react';
import {zip} from 'fflate';
import {parts, readSong, wav, type Stereo} from '../../lib/stem-audio';
import {reportSiteEvent} from '../../lib/site-events';
import {StemPlayer} from '../../lib/stem-player';
import {separate} from '../../lib/stem-separation';

const labels = ['Drums', 'Bass', 'Other instruments', 'Vocals'];
const steps = ['Decode audio', 'Load model', 'Separate tracks', 'Ready to play'];

export default function StemTool({drumless}: {drumless: boolean}) {
  const [file, setFile] = useState<File>();
  const [stage, setStage] = useState(-1);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [lanes, setLanes] = useState<Stereo[]>();
  const [original, setOriginal] = useState(false);
  const [muted, setMuted] = useState<number[]>([]);
  const [solo, setSolo] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState(false);
  const attempt = useRef({id: '', started: false, complete: false, failed: false});
  const jobReported = useRef(false);
  const [exportFormat, setExportFormat] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const mode = drumless ? 'drumless' : 'single';
  const player = useRef<StemPlayer | null>(null);
  const job = useRef<AbortController | null>(null);
  const busy = stage >= 0 && stage < 3;
  const urls = useRef(new Map<string, number>());
  const resultEpoch = useRef(0);
  useEffect(() => {
    const downloads = urls.current;
    return () => {
      resultEpoch.current++;
      job.current?.abort();
      player.current?.close();
      for (const [url, timer] of downloads) { window.clearTimeout(timer); URL.revokeObjectURL(url); }
      downloads.clear();
    };
  }, []);
  useEffect(() => {
    if (!playing) return;
    const interval = window.setInterval(() => setTime(player.current?.time ?? 0), 80);
    return () => window.clearInterval(interval);
  }, [playing]);
  useEffect(() => {
    if (!lanes) return;
    player.current?.mix([...lanes.map((_, i) => Number(!original && !muted.includes(i) && (solo === undefined || solo === i))), Number(original)]);
  }, [lanes, original, muted, solo]);

  function followUp(action: string) {
    if (!attempt.current.complete || jobReported.current) return;
    jobReported.current = true;
    reportSiteEvent('tool_job', {action, mode, attempt_id: attempt.current.id});
  }
  useEffect(() => {
    function leave() {
      if (!attempt.current.complete || jobReported.current) return;
      jobReported.current = true;
      reportSiteEvent('tool_job', {action: 'leave', mode, attempt_id: attempt.current.id});
    }
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [mode]);

  function reset() {
    resultEpoch.current++;
    job.current?.abort(); job.current = null;
    player.current?.close(); player.current = null;
    setPlaying(false); setTime(0); setLanes(undefined); setError(''); setStage(-1);
    setProgress(0); setOriginal(false); setMuted([]); setSolo(undefined); setExported(false); setExporting(false); setExportFormat('');
  }
  function choose(next?: File) { if (next) { followUp('another'); reset(); setConfirmed(false); setFile(next); } }
  async function run() {
    if (!file) { setError('Choose an audio file first.'); return; }
    followUp('retry');
    reset();
    const current = attempt.current;
    current.id ||= crypto.randomUUID();
    const props = {mode, attempt_id: current.id};
    reportSiteEvent('task_start', {...props, entry: 'file', ...(current.started && {retry: true})});
    current.started = true;
    let decoded = false;
    const controller = new AbortController();
    job.current = controller;
    const {signal} = controller;
    try {
      setStage(0);
      const song = await readSong(file).catch(() => { throw new Error('Could not read this recording. Choose a supported, intact audio file.'); });
      if (signal.aborted) return;
      decoded = true;
      reportSiteEvent('decode_ok', props);
      setStage(1); setProgress(.05);
      // Keep the original for immediate, sample-aligned A/B listening.
      const separated = await separate([song[0].slice(), song[1].slice()], signal, (processing, fraction) => {
        setStage(processing ? 2 : 1);
        setProgress(processing ? .25 + .74 * fraction : .05 + .20 * fraction);
      });
      if (signal.aborted) return;
      const outputs = drumless ? [song.map((_, channel) => {
        const result = separated[1][channel];
        for (let i = 0; i < result.length; i++) result[i] += separated[2][channel][i] + separated[3][channel][i];
        return result;
      }) as Stereo] : separated;
      player.current = new StemPlayer([...outputs, song], () => {
        setPlaying(false); setTime(player.current?.time ?? 0);
      });
      setLanes(outputs); setProgress(1); setStage(3);
      if (!current.complete) {
        current.complete = true;
        reportSiteEvent('task_complete', props);
      }
    } catch (failure) {
      if (!signal.aborted && !current.failed) {
        current.failed = true;
        reportSiteEvent('task_error', {...props, reason: decoded ? 'separation_failed' : 'decode_failed'});
      }
      if (!signal.aborted) { setStage(-1); setError(failure instanceof Error ? failure.message : 'Could not separate this recording. Try again.'); }
    } finally {
      if (job.current === controller) job.current = null;
    }
  }
  async function toggle() {
    const playback = player.current;
    if (!playback) return;
    try {
      if (playback.active) playback.pause(); else { await playback.play(); if (player.current === playback) followUp('play'); }
      if (player.current === playback) { setPlaying(playback.active); setTime(playback.time); }
    } catch { if (player.current === playback) setError('Could not start playback. Try pressing Play again.'); }
  }
  function download(name: string, blob: Blob) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = name;
    document.body.append(link); link.click(); link.remove();
    urls.current.set(url, window.setTimeout(() => { URL.revokeObjectURL(url); urls.current.delete(url); }, 30000));
    const format = drumless ? 'practice_wav' : blob.type === 'application/zip' ? 'zip' : 'stem_wav';
    reportSiteEvent('export', {format, mode, attempt_id: attempt.current.id});
    followUp('download');
    setExported(true); setExportFormat(format);
  }
  const name = file?.name.replace(/\.[^.]+$/, '') || 'song';
  function saveLane(index: number) {
    if (!lanes) return;
    try { download(`${name}-${drumless ? 'drumless' : parts[index]}.wav`, new Blob([wav(lanes[index])], {type:'audio/wav'})); }
    catch { setError('Could not prepare the WAV file. Try a shorter recording.'); }
  }
  function saveZip() {
    if (!lanes) return;
    const epoch = resultEpoch.current;
    setExporting(true);
    try {
      zip(Object.fromEntries(lanes.map((lane, i) => [`${name}-${parts[i]}.wav`, wav(lane)])), {level:0}, (failure, bytes) => {
        if (epoch !== resultEpoch.current) return;
        setExporting(false);
        if (failure) setError('Could not prepare the ZIP. Try downloading each WAV separately.');
        else download(`${name}-stems.zip`, new Blob([new Uint8Array(bytes)], {type:'application/zip'}));
      });
    } catch { setExporting(false); setError('Could not prepare the ZIP. Try downloading each WAV separately.'); }
  }
  return <div className="stem-tool" data-capability={drumless ? 'drumless-song' : 'split-song'} data-operation={drumless ? 'practice-export' : 'aligned-export'} aria-busy={busy}>
    <label className="stem-drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose(e.dataTransfer.files[0]); }}>
      <span>Choose or drop one song</span>
      <input type="file" name={drumless ? 'practice-song' : 'song'} data-tool-input={drumless ? 'practice-song' : 'song'} accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg" onChange={e => { choose(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }}/>
      {file && <span className="stem-status">{file.name}</span>}
    </label>
    <p>Audio stays on this device. First run downloads the 81 MB model.</p>
    {busy ? <button type="button" onClick={reset}>Cancel</button> : <button type="button" className="stem-run" data-tool-primary onClick={() => void run()}>{drumless ? 'Remove drums' : 'Split song'}</button>}
    {stage >= 0 && <div>
      <p role="status">{steps[stage]}</p>
      {busy && <progress className="stem-progress" aria-label="Separation progress" value={progress} max={1}/>}
      {busy && <ol className="stem-steps">{steps.map((step,i) => <li key={step} aria-current={stage === i ? 'step' : undefined}>{i < stage ? '✓ ' : ''}{step}</li>)}</ol>}
    </div>}
    {error && <p role="alert" className="stem-error">{error}</p>}
    {lanes && <div data-player data-state="ready" data-tool-output>
      <div className="stem-transport">
        <button type="button" onClick={() => void toggle()}>{playing ? 'Pause' : 'Play'}</button>
        <input type="range" aria-label="Playback position" min={0} max={player.current?.duration ?? 0} step={.01} value={time} onChange={e => { followUp('adjust'); player.current?.seek(e.currentTarget.valueAsNumber); setTime(e.currentTarget.valueAsNumber); }}/>
        <button type="button" aria-pressed={original} onClick={() => { followUp('adjust'); setOriginal(!original); }}>Original mix</button>
      </div>
      <ul className="stem-lanes">{lanes.map((_,i) => {
        const label = drumless ? 'Drumless track' : labels[i];
        return <li key={label} data-stem={drumless ? 'drumless' : parts[i]}>
          <strong>{label}</strong>
          {!drumless && <><button type="button" aria-label={`Solo ${label}`} aria-pressed={solo === i} onClick={() => { followUp('adjust'); setOriginal(false); setSolo(solo === i ? undefined : i); setMuted(list => list.filter(value => value !== i)); }}>Solo</button>
          <button type="button" aria-label={`Mute ${label}`} aria-pressed={muted.includes(i)} onClick={() => { followUp('adjust'); setOriginal(false); setMuted(muted.includes(i) ? muted.filter(x => x !== i) : [...muted,i]); }}>Mute</button></>}
          <button type="button" aria-label={`Download ${label} WAV`} onClick={() => saveLane(i)}>Download WAV</button>
        </li>;
      })}</ul>
      {!drumless && <button type="button" disabled={exporting} onClick={saveZip}>{exporting ? 'Packing ZIP…' : 'Export four stems as ZIP'}</button>}
      {exportFormat && !confirmed && <button type="button" onClick={() => {
        setConfirmed(true);
        reportSiteEvent('export_confirmed', {format: exportFormat});
      }}>I reopened the downloaded file</button>}
      {exported && !drumless && <p>Working through a set? <a href="#batch-tool">See upcoming batch features</a>.</p>}
    </div>}
  </div>;
}
