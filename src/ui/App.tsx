import { FolderOpen, Map as MapIcon, Shield } from 'lucide-react';
import { useEffect, useState } from 'react';
import { editor } from '../core/editor';
import { clearAutosave, deserializeDoc, readAutosave, serializeDoc, writeAutosave, type AutosaveEntry } from '../core/project';
import { useApp } from '../core/store';
import { renderText } from '../core/text';
import { handleGlobalKey, openFiles, pickFiles } from './commands';
import { DialogHost, NewDocForm } from './dialogs/Dialogs';
import { DocTabs } from './DocTabs';
import { MenuBar } from './MenuBar';
import { OptionsBar } from './OptionsBar';
import { ColorPanel } from './panels/ColorPanel';
import { HistoryPanel } from './panels/HistoryPanel';
import { LayersPanel } from './panels/LayersPanel';
import { TextPanel } from './panels/TextPanel';
import { Timeline } from './panels/Timeline';
import { BonesPanel } from './panels/BonesPanel';
import { StatusBar } from './StatusBar';
import { Toolbar } from './Toolbar';
import { Viewport } from './Viewport';

function Toast() {
  const toast = useApp((s) => s.toast);
  return toast ? (
    <div className="toast" role="status">
      {toast}
    </div>
  ) : null;
}

function Welcome({ restore, onRestore }: { restore: AutosaveEntry | null; onRestore: () => void }) {
  const open = useApp((s) => s.openDialog);
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <h1>
          <span className="logo big" /> Digital Art
        </h1>
        <p className="lead">Paint, edit and compose illustrations, album covers and tabletop art right in the browser.</p>
        <div className="welcome-actions">
          {restore && (
            <button className="btn primary" onClick={onRestore}>
              Restore last session ({restore.docs.length} image{restore.docs.length === 1 ? '' : 's'}, {new Date(restore.savedAt).toLocaleString()})
            </button>
          )}
          <button className="btn" onClick={async () => openFiles(await pickFiles('image/*,.json'))}>
            <FolderOpen size={15} /> Open image or project
          </button>
          <button className="btn" onClick={() => open('battlemap')}>
            <MapIcon size={15} /> New battle map
          </button>
          <button className="btn" onClick={() => open('token')}>
            <Shield size={15} /> Make a token
          </button>
        </div>
        <NewDocForm />
        <p className="hint">Tip: drop an image anywhere, or paste one with Ctrl+V. Press ? for shortcuts.</p>
      </div>
    </div>
  );
}

/** Snapshot every open image to IndexedDB a few seconds after the last change. */
function useAutosave() {
  const version = useApp((s) => s.version);
  useEffect(() => {
    const t = setTimeout(async () => {
      const docs = [...editor.docs.values()];
      try {
        if (!docs.length) return;
        const total = docs.reduce((n, d) => n + d.width * d.height * d.layers.length, 0);
        if (total > 200_000_000) return; // too big to autosave quickly
        writeAutosave({ savedAt: Date.now(), docs: await Promise.all(docs.map(serializeDoc)) });
      } catch {
        /* storage full or private mode: skip */
      }
    }, 4000);
    return () => clearTimeout(t);
  }, [version]);
}

export function App() {
  const activeDocId = useApp((s) => s.activeDocId);
  const showTimeline = useApp((s) => s.showTimeline);
  const animated = useApp((s) => s.version >= 0 && (editor.doc?.frames.length ?? 1) > 1);
  const timeline = !!activeDocId && (showTimeline || animated);
  const [restore, setRestore] = useState<AutosaveEntry | null>(null);
  const [dragging, setDragging] = useState(false);
  useAutosave();

  useEffect(() => {
    readAutosave()
      .then((r) => r && r.docs.length && setRestore(r))
      .catch(() => {});
    const onKey = (e: KeyboardEvent) => handleGlobalKey(e);
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      if (editor.doc) editor.pasteImageBlob(file);
      else editor.openImageFile(file, 'Pasted image');
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      const unsaved = [...editor.docs.values()].some((d) => d.history.index !== d.savedIndex);
      if (unsaved) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    window.addEventListener('beforeunload', onUnload);
    // Web fonts arrive after first paint: redraw text layers once they're ready.
    document.fonts?.ready.then(() => {
      for (const d of editor.docs.values()) for (const l of d.layers) if (l.text) renderText(l);
      editor.changed();
    });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  const doRestore = async () => {
    if (!restore) return;
    for (const p of restore.docs) editor.addDoc(await deserializeDoc(p));
    setRestore(null);
  };

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={async (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragging(false);
        const files = [...e.dataTransfer.files];
        if (editor.doc && files.length === 1 && files[0].type.startsWith('image/') && !e.shiftKey) await editor.pasteImageBlob(files[0]);
        else await openFiles(files);
      }}
    >
      <MenuBar />
      <OptionsBar />
      <div className="workspace">
        <Toolbar />
        <main className={`center ${timeline ? 'with-timeline' : ''}`}>
          <DocTabs />
          {activeDocId ? (
            <Viewport />
          ) : (
            <Welcome
              restore={restore}
              onRestore={() => {
                doRestore();
                clearAutosave().catch(() => {});
              }}
            />
          )}
          {timeline && <Timeline />}
        </main>
        <aside className="sidebar">
          <ColorPanel />
          {activeDocId && <TextPanel />}
          {activeDocId && <BonesPanel />}
          {activeDocId && <LayersPanel />}
          {activeDocId && <HistoryPanel />}
        </aside>
      </div>
      <StatusBar />
      <DialogHost />
      <Toast />
      {dragging && <div className="drop-hint">Drop to open (onto an open image to add it as a layer)</div>}
    </div>
  );
}
