import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Flag } from './ui';
import type { countries } from '../types/database';

/** „Łotwa” → „lotwa”, żeby wyszukiwanie działało też bez polskich znaków. */
function normalize(text: string): string {
  return text.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim();
}

/**
 * Wybór kraju z flagami i wyszukiwarką. Zastępuje natywny <select>, w którym
 * nie da się pokazać obrazków. Lista otwiera się w górę, nad polem.
 */
export function CountryPicker({ id, countryList, value, onChange, disabled, className = '',
  emptyText = 'Nie ma takiego kraju na liście. Może być już zajęty albo niedostępny.',
}: {
  id: string;
  countryList: countries[];
  value: string;
  onChange: (countryId: string) => void;
  disabled?: boolean;
  className?: string;
  emptyText?: string;
}) {
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = countryList.find((country) => String(country.id) === value) ?? null;
  const query = normalize(term);
  const visible = query
    ? countryList.filter((country) => normalize(country.name).includes(query) || country.code.toLowerCase() === query)
    : countryList;

  useEffect(() => {
    if (open) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex, term]);

  function show() {
    if (open) return;
    setTerm('');
    setActiveIndex(Math.max(0, countryList.findIndex((country) => String(country.id) === value)));
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setTerm('');
  }

  function choose(country: countries) {
    onChange(String(country.id));
    close();
  }

  function handleKey(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => Math.min(Math.max(index + step, 0), Math.max(visible.length - 1, 0)));
    } else if (event.key === 'Enter' && open) {
      // Enter wybiera kraj, a nie wysyła formularz.
      event.preventDefault();
      if (visible[activeIndex]) choose(visible[activeIndex]);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Flag country={selected} className="h-9 w-12" />
      <div className="relative min-w-0 flex-1">
        <input id={id} type="text" role="combobox" autoComplete="off" required disabled={disabled}
          aria-expanded={open} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && visible[activeIndex] ? `${listId}-${visible[activeIndex].id}` : undefined}
          value={open ? term : selected?.name ?? ''}
          placeholder={open && selected ? selected.name : 'Wybierz lub wyszukaj kraj'}
          onFocus={show} onClick={show} onBlur={close} onKeyDown={handleKey}
          onChange={(event) => { setOpen(true); setTerm(event.target.value); setActiveIndex(0); }}
          className={`${className} pr-10`} />
        <ChevronDown className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition ${open ? '' : 'rotate-180'}`} />
        {open && (
          <ul ref={listRef} id={listId} role="listbox" aria-label="Kraje do wyboru"
            onMouseDown={(event) => event.preventDefault()}
            className="absolute bottom-full z-20 mb-1 max-h-64 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#0d1328] p-1 shadow-2xl">
            {visible.map((country, index) => {
              const isSelected = String(country.id) === value;
              return (
                <li key={country.id} id={`${listId}-${country.id}`} role="option" aria-selected={isSelected} data-active={index === activeIndex}
                  onMouseMove={() => setActiveIndex(index)} onClick={() => choose(country)}
                  className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm ${index === activeIndex ? 'bg-white/10 text-white' : 'text-slate-200'}`}>
                  {country.flag_url
                    ? <img src={country.flag_url} alt="" loading="lazy" className="h-5 w-7 shrink-0 rounded object-cover" />
                    : <Flag country={country} />}
                  <span className="min-w-0 flex-1 truncate">{country.name}</span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-cyan-300" />}
                </li>
              );
            })}
            {!visible.length && <li className="px-3 py-2 text-sm text-slate-400">{emptyText}</li>}
          </ul>
        )}
      </div>
    </div>
  );
}
