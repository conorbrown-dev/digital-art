import { editor } from '../core/editor';
import { useApp } from '../core/store';
import { playRange } from './anim';

let timer = 0;
let dir = 1;
let docId = '';

/** Play the animation (or the chosen tag) using each frame's own duration. */
export function play() {
  const doc = editor.doc;
  if (!doc || doc.frames.length < 2) {
    useApp.getState().showToast('Add a second frame to play an animation.');
    return;
  }
  editor.cancelLive();
  const r = playRange(doc, useApp.getState().playTag);
  dir = r.direction === 'reverse' ? -1 : 1;
  if (doc.frameIndex < r.from || doc.frameIndex > r.to) doc.showFrame(dir > 0 ? r.from : r.to);
  docId = doc.id;
  useApp.setState({ playing: true });
  editor.changed();
  schedule();
}

export function stop() {
  clearTimeout(timer);
  if (useApp.getState().playing) {
    useApp.setState({ playing: false });
    editor.changed();
  }
}

export function togglePlay() {
  if (useApp.getState().playing) stop();
  else play();
}

function schedule() {
  clearTimeout(timer);
  const doc = editor.doc;
  if (!doc) return;
  timer = window.setTimeout(step, doc.frame.duration);
}

function step() {
  const doc = editor.doc;
  const s = useApp.getState();
  if (!doc || !s.playing || doc.id !== docId || doc.frames.length < 2) {
    stop();
    return;
  }
  const r = playRange(doc, s.playTag);
  const bounce = r.direction === 'pingpong' || s.loop === 'pingpong';
  let next = doc.frameIndex + dir;
  if (next > r.to || next < r.from) {
    if (s.loop === 'once') {
      stop();
      return;
    }
    if (bounce && r.to > r.from) {
      dir = -dir;
      next = doc.frameIndex + dir;
    } else next = dir > 0 ? r.from : r.to;
  }
  doc.showFrame(Math.max(0, Math.min(doc.frames.length - 1, next)));
  editor.changed();
  schedule();
}
