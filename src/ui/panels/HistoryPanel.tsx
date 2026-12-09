import { editor } from '../../core/editor';
import { useApp } from '../../core/store';
import { Section } from '../controls';

export function HistoryPanel() {
  useApp((s) => s.version);
  const doc = editor.doc;
  if (!doc) return null;
  const h = doc.history;
  return (
    <Section title="History" defaultOpen={false}>
      <ol className="history">
        <li className={h.index === 0 ? 'current' : ''} onClick={() => editor.jumpHistory(0)}>
          Open
        </li>
        {h.entries.map((e, i) => (
          <li key={i} className={(i + 1 === h.index ? 'current' : '') + (i + 1 > h.index ? ' undone' : '')} onClick={() => editor.jumpHistory(i + 1)}>
            {e.label}
          </li>
        ))}
      </ol>
    </Section>
  );
}
