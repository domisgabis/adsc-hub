import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, CircleHelp, Clapperboard, ListOrdered, Pencil, ScrollText } from 'lucide-react';
import { FaqEditor, IntroEditor, RulesEditor, StepsEditor } from '../components/AboutEditors';
import { ArtistLink } from '../components/links';
import { Card, Notice, SectionHeading } from '../components/ui';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import { useLoad } from '../hooks/useLoad';
import { loadAbout, loadBannedArtists, saveAboutSection, type AboutData, type AboutSectionId, type AboutSections, type BannedArtist } from '../lib/aboutContent';
import { errorMessage, youtubeId } from '../lib/format';
import { can } from '../lib/permissions';
import { buttonClass } from '../lib/styles';

const SECTIONS = [
  { id: 'opis', label: 'O konkursie' },
  { id: 'przebieg', label: 'Przebieg edycji' },
  { id: 'regulamin', label: 'Regulamin' },
  { id: 'faq', label: 'FAQ' },
] as const;

/** Miejsce na przyklejony pasek nawigacji i spis sekcji. */
const sectionClass = 'scroll-mt-36 space-y-4';

function scrollToSection(id: string) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.getElementById(id)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
}

/** Sekcja, której początek minął już górę ekranu; na końcu strony — ostatnia. */
function useActiveSection(): string {
  const [active, setActive] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    function update() {
      const atBottom = window.scrollY > 0
        && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = SECTIONS.filter(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= 160);
      setActive((atBottom ? SECTIONS.at(-1) : passed.at(-1))?.id ?? SECTIONS[0].id);
    }
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return active;
}

function IntroVideo({ url }: { url: string }) {
  const videoId = youtubeId(url);
  return (
    <div className="aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-black/40">
      {videoId ? (
        <iframe src={`https://www.youtube-nocookie.com/embed/${videoId}`} title="Film wprowadzający do ADSC" className="h-full w-full"
          allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
          <Clapperboard className="h-9 w-9 text-fuchsia-300" />
          <p className="font-bold text-white">Film wprowadzający pojawi się wkrótce</p>
        </div>
      )}
    </div>
  );
}

/** Artyści z wyczerpanym limitem startów — prosto z bazy, bez ręcznej edycji. */
function BannedArtists({ artists }: { artists: BannedArtist[] }) {
  return (
    <details className="group mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-2.5 font-semibold text-white hover:text-cyan-200 [&::-webkit-details-marker]:hidden">
        Zbanowani artyści ({artists.length})
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
      </summary>
      <ul className="grid gap-x-6 gap-y-2 pb-3 sm:grid-cols-2">
        {artists.map((artist) => <li key={artist.id}><ArtistLink artistId={artist.id} className="text-cyan-200 underline underline-offset-2">{artist.name}</ArtistLink></li>)}
      </ul>
    </details>
  );
}

export function AboutPage() {
  const { profile } = useAuthAndProfile();
  const [params, setParams] = useSearchParams();
  const active = useActiveSection();
  const [data, setData] = useState<AboutData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** null = nie udało się wczytać (lista jest wtedy ukryta). */
  const [banned, setBanned] = useState<BannedArtist[] | null>(null);
  const [editing, setEditing] = useState<Record<AboutSectionId, boolean>>({ intro: false, steps: false, rules: false, faq: false });
  const canEdit = can.editAbout(profile?.role);

  useLoad(useCallback(async () => {
    const [about, artists] = await Promise.allSettled([loadAbout(), loadBannedArtists()]);
    if (artists.status === 'fulfilled') setBanned(artists.value);
    if (about.status === 'fulfilled') setData(about.value);
    else setLoadError(errorMessage(about.reason));
  }, []));

  // HashRouter zajmuje „#” w adresie, więc link do sekcji to /about?sekcja=regulamin.
  const linked = params.get('sekcja');
  const loaded = data !== null;
  useEffect(() => {
    if (linked && loaded) scrollToSection(linked);
  }, [linked, loaded]);

  function goTo(id: string) {
    if (linked === id) scrollToSection(id);
    else setParams({ sekcja: id }, { replace: true });
  }

  if (loadError) return <Notice tone="danger">Nie udało się wczytać strony „O konkursie”: {loadError}</Notice>;
  if (!data) return <p className="text-sm text-slate-500">Wczytywanie...</p>;

  const { intro, steps, rules, faq } = data.sections;
  const { versions } = data;

  function setOpen(section: AboutSectionId, open: boolean) {
    setEditing((current) => ({ ...current, [section]: open }));
  }

  /** Wspólne właściwości edytora danej sekcji. */
  function editorProps<K extends AboutSectionId>(section: K) {
    return {
      onClose: () => setOpen(section, false),
      onSave: async (content: AboutSections[K]) => {
        const version = await saveAboutSection(section, content, versions[section]);
        setData((current) => current && {
          sections: { ...current.sections, [section]: content },
          versions: { ...current.versions, [section]: version },
        });
      },
    };
  }

  function editButton(section: AboutSectionId, label: string) {
    if (!canEdit || editing[section]) return null;
    return (
      <button type="button" onClick={() => setOpen(section, true)} className={buttonClass.accent} aria-label={`Edytuj: ${label}`}>
        <Pencil className="h-3.5 w-3.5" /> Edytuj
      </button>
    );
  }

  return (
    <div className="space-y-8">
      <nav aria-label="Sekcje strony" className="sticky top-[70px] z-30 -mx-4 -mt-6 flex gap-1.5 overflow-x-auto border-b border-white/10 bg-[#060814]/90 px-4 py-2.5 backdrop-blur-xl sm:-mt-8">
        {SECTIONS.map(({ id, label }) => (
          <button key={id} type="button" onClick={() => goTo(id)} aria-current={active === id ? 'location' : undefined}
            className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition sm:text-sm ${active === id
              ? 'border-cyan-400/40 bg-cyan-500/15 text-white'
              : 'border-white/10 text-slate-300 hover:bg-white/5'}`}>
            {label}
          </button>
        ))}
      </nav>

      <section id="opis" className={sectionClass}>
        {editing.intro ? <IntroEditor value={intro} {...editorProps('intro')} /> : (
          <Card className="grid items-center gap-6 sm:p-7 lg:grid-cols-2">
            <div className="space-y-4">
              <h1 className="text-2xl font-extrabold leading-tight text-white sm:text-3xl">{intro.title}</h1>
              {intro.text.split(/\n\s*\n/).map((paragraph, index) => <p key={index} className="whitespace-pre-line leading-relaxed text-slate-300">{paragraph}</p>)}
              {editButton('intro', 'O konkursie')}
            </div>
            <IntroVideo url={intro.video_url} />
          </Card>
        )}
      </section>

      <section id="przebieg" className={sectionClass}>
        <SectionHeading icon={ListOrdered} title="Przebieg edycji" subtitle="Od zgłoszenia piosenki do ogłoszenia zwycięzcy">{editButton('steps', 'Przebieg edycji')}</SectionHeading>
        {editing.steps ? <StepsEditor value={steps} {...editorProps('steps')} /> : (
          <ol className="grid gap-3 md:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))]">
            {steps.items.map((step, index) => (
              <li key={index} className="adsc-card flex gap-3 rounded-2xl p-4 lg:flex-col">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-400/35 bg-cyan-500/15 text-sm font-black text-cyan-100" aria-hidden="true">{index + 1}</span>
                <div className="min-w-0">
                  <h3 className="break-words font-bold text-white">{step.title}</h3>
                  <p className="mt-1 whitespace-pre-line break-words text-sm leading-relaxed text-slate-300">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section id="regulamin" className={sectionClass}>
        <SectionHeading icon={ScrollText} title="Regulamin konkursu">{editButton('rules', 'Regulamin konkursu')}</SectionHeading>
        {editing.rules ? <RulesEditor value={rules} {...editorProps('rules')} /> : (
          <Card>
            <ol className="space-y-4">
              {rules.items.map((rule, index) => (
                <li key={index} className="flex gap-3 text-sm leading-relaxed text-slate-300">
                  <span className="w-7 shrink-0 text-right font-bold tabular-nums text-cyan-300">{index + 1}.</span>
                  <div className="min-w-0 max-w-[75ch]">
                    <p className="whitespace-pre-line break-words">{rule.text}</p>
                    {rule.show_banned && banned && banned.length > 0 && <BannedArtists artists={banned} />}
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </section>

      <section id="faq" className={sectionClass}>
        <SectionHeading icon={CircleHelp} title="Najczęstsze pytania" subtitle="Kliknij pytanie, aby zobaczyć odpowiedź">{editButton('faq', 'Najczęstsze pytania')}</SectionHeading>
        {editing.faq ? <FaqEditor value={faq} {...editorProps('faq')} /> : (
          <div className="adsc-card divide-y divide-white/10 rounded-2xl px-5">
            {faq.items.map((item, index) => (
              <details key={index} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold text-white hover:text-cyan-200 [&::-webkit-details-marker]:hidden">
                  {item.question}
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition group-open:rotate-180" />
                </summary>
                <p className="max-w-[75ch] whitespace-pre-line break-words pb-4 text-sm leading-relaxed text-slate-300">{item.answer}</p>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
