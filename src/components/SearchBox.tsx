import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { SUBSYSTEM_LABEL, searchParts } from '../store/catalog';
import { useShowroom } from '../store/useShowroom';

/** Quick part search by name, `PART_*` ID or OEM number. Press "/" to focus. */
export function SearchBox() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const select = useShowroom((state) => state.select);
  const hover = useShowroom((state) => state.hover);

  const results = useMemo(() => searchParts(query), [query]);
  const showList = open && query.trim().length > 0;

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === '/' && target?.tagName !== 'INPUT') {
        event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const choose = (id: string) => {
    select(id);
    hover(null);
    setQuery('');
    setOpen(false);
    input.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setCursor((cursor + step + results.length) % results.length);
      }
    } else if (event.key === 'Enter' && results[cursor]) {
      choose(results[cursor].id);
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      setQuery('');
      input.current?.blur();
    }
  };

  return (
    <div className="search">
      <input
        ref={input}
        type="search"
        placeholder="Search parts or OEM number   /"
        aria-label="Search parts"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <ul className="search__results glass" role="listbox" aria-label="Matching parts">
          {results.length === 0 && <li className="search__empty">No matching part</li>}
          {results.map((part, index) => (
            <li key={part.id}>
              <button
                type="button"
                role="option"
                aria-selected={index === cursor}
                // mousedown, not click: fires before the input's blur closes the list
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(part.id);
                }}
                onMouseEnter={() => setCursor(index)}
              >
                {part.display_name}
                <span className="search__meta">
                  {SUBSYSTEM_LABEL[part.subsystem]} · {part.oem_part_number}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
