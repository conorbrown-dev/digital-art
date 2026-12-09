import { Redo2, Undo2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { editor } from '../core/editor';
import { useApp } from '../core/store';
import { buildMenus, type MenuItem } from './commands';

function Items({ items, onDone }: { items: MenuItem[]; onDone: () => void }) {
  const [sub, setSub] = useState<number | null>(null);
  return (
    <ul className="menu" role="menu">
      {items.map((it, i) =>
        it.sep ? (
          <li key={i} className="menu-sep" role="separator" />
        ) : (
          <li
            key={i}
            role="menuitem"
            aria-disabled={it.disabled?.() || undefined}
            className={'menu-item' + (it.disabled?.() ? ' disabled' : '') + (it.sub ? ' has-sub' : '')}
            onMouseEnter={() => setSub(it.sub ? i : null)}
            onClick={(e) => {
              e.stopPropagation();
              if (it.sub) {
                setSub(i);
                return;
              }
              if (it.disabled?.()) return;
              onDone();
              it.run?.();
            }}
          >
            <span className="menu-check">{it.checked?.() ? '✓' : ''}</span>
            <span className="menu-label">{it.label}</span>
            {it.key && <kbd>{it.key}</kbd>}
            {it.sub && <span className="menu-arrow">▸</span>}
            {it.sub && sub === i && (
              <div className="submenu">
                <Items items={it.sub} onDone={onDone} />
              </div>
            )}
          </li>
        ),
      )}
    </ul>
  );
}

export function MenuBar() {
  useApp((s) => s.version);
  useApp((s) => s.activeDocId);
  const [open, setOpen] = useState<number | null>(null);
  const menus = useMemo(() => buildMenus(), []);
  const ref = useRef<HTMLDivElement>(null);
  const doc = editor.doc;

  useEffect(() => {
    if (open === null) return;
    const off = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(null);
    };
    window.addEventListener('pointerdown', off);
    return () => window.removeEventListener('pointerdown', off);
  }, [open]);

  return (
    <header className="menubar" ref={ref}>
      <div className="brand" title="Digital Art">
        <span className="logo" />
        <span>Digital Art</span>
      </div>
      {menus.map((m, i) => (
        <div key={m.label} className={'menubar-item' + (open === i ? ' open' : '')}>
          <button onClick={() => setOpen(open === i ? null : i)} onMouseEnter={() => open !== null && setOpen(i)}>
            {m.label}
          </button>
          {open === i && <Items items={m.items} onDone={() => setOpen(null)} />}
        </div>
      ))}
      <span className="spacer" />
      <button className="icon-btn" title="Undo (Ctrl+Z)" disabled={!doc?.history.canUndo} onClick={() => editor.undo()}>
        <Undo2 size={16} />
      </button>
      <button className="icon-btn" title="Redo (Ctrl+Shift+Z)" disabled={!doc?.history.canRedo} onClick={() => editor.redo()}>
        <Redo2 size={16} />
      </button>
    </header>
  );
}
