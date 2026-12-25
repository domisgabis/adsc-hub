import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Pasek nawigacji wewnątrz strony (edycja, „O konkursie”), przyklejony pod
 * głównym paskiem aplikacji. `lead` stoi z lewej na stałe, `children` (pozycje
 * w stylu subNavItemClass) przewijają się na wąskim ekranie. Tło sięga krawędzi
 * okna — cień przycięty clip-path nie powoduje przewijania w poziomie.
 */
export function SubNav({ label, active, lead, children }: {
  label: string;
  /** Aktywna pozycja — po jej zmianie pasek przewija się tak, żeby była widoczna. */
  active: string;
  lead: ReactNode;
  children: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const current = scroller?.querySelector<HTMLElement>('[aria-current]');
    if (scroller && current) scroller.scrollTo({ left: current.offsetLeft - (scroller.clientWidth - current.clientWidth) / 2 });
  }, [active]);

  return (
    <nav aria-label={label}
      className="sticky top-[70px] z-30 -mt-6 flex items-center gap-2 bg-[#0b1024] py-1.5 shadow-[0_0_0_100vmax_#0b1024] [clip-path:inset(0_-100vmax)] sm:-mt-8">
      {lead}
      <div ref={scrollerRef} className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
        {children}
      </div>
    </nav>
  );
}
