"use client";

import { useId, useMemo, useState } from "react";

/** keywords are searched but never shown (short names such as "Binus" or "UGM"). */
export type SearchOption = { value: string; label: string; hint?: string; keywords?: string };

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Type-to-search combobox for long lists (thousands of districts, campuses). Picks only from the list. */
export function SearchSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
  error,
  maxResults = 8,
}: {
  label: string;
  options: SearchOption[];
  value: string | null;
  onChange: (value: string) => void;
  placeholder?: string;
  error?: string;
  maxResults?: number;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const selected = options.find((o) => o.value === value);
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const indexed = useMemo(() => options.map((o) => ({ o, hay: fold(`${o.label} ${o.hint ?? ""} ${o.keywords ?? ""}`), head: fold(o.label) })), [options]);
  const results = useMemo(() => {
    const words = fold(query ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) return indexed.slice(0, maxResults).map((x) => x.o);
    return indexed
      .filter((x) => words.every((w) => x.hay.includes(w)))
      .sort((a, b) => Number(!a.head.startsWith(words[0])) - Number(!b.head.startsWith(words[0])))
      .slice(0, maxResults)
      .map((x) => x.o);
  }, [indexed, query, maxResults]);

  const pick = (o: SearchOption) => {
    onChange(o.value);
    setQuery(null);
    setOpen(false);
  };
  const shown = query ?? (selected ? selected.label : "");

  return (
    <div className="relative flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-ink2">
        {label}
      </label>
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-e` : selected?.hint ? `${id}-h` : undefined}
        placeholder={placeholder}
        value={shown}
        onFocus={(e) => {
          setOpen(true);
          setActive(0);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setOpen(false);
          setQuery(null);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter" && open && results[active]) {
            e.preventDefault();
            pick(results[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
            setQuery(null);
          }
        }}
        className="box-border h-[46px] w-full rounded-field border bg-inset2 px-3.5 font-[inherit] text-base text-ink sm:text-[15px]"
        style={{ borderColor: error ? "var(--danger-solid)" : "var(--line)" }}
      />
      {!open && selected?.hint && (
        <span id={`${id}-h`} className="text-xs text-muted">
          {selected.hint}
        </span>
      )}
      {open && (
        <ul id={listId} role="listbox" aria-label={label} className="absolute top-full right-0 left-0 z-30 m-0 mt-1 max-h-[320px] list-none overflow-auto rounded-field border border-line bg-[var(--hole)] p-1 shadow-lg">
          {results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted">No match. Try another spelling.</li>
          ) : (
            results.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onMouseEnter={() => setActive(i)}
                className="cursor-pointer rounded-sm px-3 py-2"
                style={{ background: i === active ? "var(--chip)" : "transparent" }}
              >
                <span className="block text-sm font-semibold text-ink">{o.label}</span>
                {o.hint && <span className="block text-xs text-muted">{o.hint}</span>}
              </li>
            ))
          )}
        </ul>
      )}
      {error && (
        <div id={`${id}-e`} role="alert" className="text-[13px] text-warn">
          {error}
        </div>
      )}
    </div>
  );
}
