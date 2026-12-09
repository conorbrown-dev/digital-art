import { Plus, X } from 'lucide-react';
import { editor } from '../core/editor';
import { useApp } from '../core/store';

export function DocTabs() {
  const order = useApp((s) => s.docOrder);
  const active = useApp((s) => s.activeDocId);
  useApp((s) => s.version);
  return (
    <div className="doc-tabs" role="tablist">
      {order.map((id) => {
        const d = editor.docs.get(id);
        if (!d) return null;
        const unsaved = d.history.index !== d.savedIndex;
        return (
          <div key={id} role="tab" aria-selected={id === active} className={'doc-tab' + (id === active ? ' active' : '')} onClick={() => editor.setActiveDoc(id)}>
            <span>
              {d.name}
              {unsaved ? ' •' : ''}
            </span>
            <small>
              {d.width}×{d.height}
            </small>
            <button
              className="icon-btn"
              aria-label={`Close ${d.name}`}
              onClick={(e) => {
                e.stopPropagation();
                editor.closeDoc(id);
              }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
      <button className="icon-btn" title="New image (Ctrl+N)" onClick={() => useApp.getState().openDialog('new')}>
        <Plus size={14} />
      </button>
    </div>
  );
}
