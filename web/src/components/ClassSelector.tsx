import { memo, useMemo, useState } from 'react';
import { LAYOUT_BREAKPOINT_PX } from '../constants';
import { COCO_CLASSES } from '../lib/cocoClasses';

interface Props {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}

function ClassSelector({ selected, onChange }: Props) {
  const [query, setQuery] = useState('');
  const [initiallyOpen] = useState(
    () => typeof window !== 'undefined' && window.innerWidth >= LAYOUT_BREAKPOINT_PX
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? COCO_CLASSES.filter(c => c.includes(q)) : COCO_CLASSES;
  }, [query]);

  const toggle = (name: string) => {
    const next = new Set(selected);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    onChange(next);
  };

  // With a search active, select/clear only the visible classes.
  const selectVisible = () => onChange(new Set([...selected, ...visible]));
  const clearVisible = () => {
    const next = new Set(selected);
    visible.forEach(c => next.delete(c));
    onChange(next);
  };

  return (
    <details className="class-selector" open={initiallyOpen}>
      <summary>Target classes ({selected.size})</summary>
      <div className="class-selector-tools">
        <input
          type="search"
          placeholder="Search…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label="Search classes"
        />
        <button type="button" onClick={selectVisible}>
          Select all
        </button>
        <button type="button" onClick={clearVisible}>
          Clear
        </button>
      </div>
      <ul className="class-list">
        {visible.map(name => (
          <li key={name}>
            <label>
              <input type="checkbox" checked={selected.has(name)} onChange={() => toggle(name)} />
              {name}
            </label>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default memo(ClassSelector);
