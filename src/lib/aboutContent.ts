import { supabase } from './supabase';
import type { Json } from '../types/database';

/**
 * Treść strony „O konkursie” — trzymana w tabeli about_content (jeden wiersz
 * na sekcję), edytowana na samej stronie przez role z can.editAbout.
 */
export type AboutStep = { title: string; text: string };
/** show_banned — pod punktem rozwija się lista artystów z wyczerpanym limitem startów. */
export type AboutRule = { text: string; show_banned: boolean };
export type AboutFaq = { question: string; answer: string };

export interface AboutSections {
  intro: { title: string; text: string; video_url: string };
  steps: { items: AboutStep[] };
  rules: { items: AboutRule[] };
  faq: { items: AboutFaq[] };
}

export type AboutSectionId = keyof AboutSections;

export interface AboutData {
  sections: AboutSections;
  /** Znaczniki ostatniej zmiany — chronią przed nadpisaniem cudzej edycji. */
  versions: Record<AboutSectionId, string>;
}

export type BannedArtist = { id: number; name: string };

type JsonObject = { [key: string]: Json | undefined };

function asObject(value: Json | undefined): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function str(value: Json | undefined): string {
  return typeof value === 'string' ? value : '';
}

function items(content: JsonObject): JsonObject[] {
  return Array.isArray(content.items) ? content.items.map(asObject) : [];
}

export async function loadAbout(): Promise<AboutData> {
  const { data, error } = await supabase.from('about_content').select('section,content,updated_at');
  if (error) throw error;
  const row = (section: AboutSectionId) => {
    const found = data.find((item) => item.section === section);
    if (!found) throw new Error(`Brak sekcji „${section}” w bazie.`);
    return { content: asObject(found.content), version: found.updated_at };
  };
  const intro = row('intro');
  const steps = row('steps');
  const rules = row('rules');
  const faq = row('faq');
  return {
    sections: {
      intro: { title: str(intro.content.title), text: str(intro.content.text), video_url: str(intro.content.video_url) },
      steps: { items: items(steps.content).map((item) => ({ title: str(item.title), text: str(item.text) })) },
      rules: { items: items(rules.content).map((item) => ({ text: str(item.text), show_banned: item.show_banned === true })) },
      faq: { items: items(faq.content).map((item) => ({ question: str(item.question), answer: str(item.answer) })) },
    },
    versions: { intro: intro.version, steps: steps.version, rules: rules.version, faq: faq.version },
  };
}

/** Zapisuje sekcję i zwraca jej nowy znacznik zmiany. */
export async function saveAboutSection<K extends AboutSectionId>(section: K, content: AboutSections[K], version: string): Promise<string> {
  const { data, error } = await supabase
    .from('about_content')
    .update({ content: content as unknown as Json })
    .eq('section', section)
    .eq('updated_at', version)
    .select('updated_at')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Nie zapisano: ktoś zmienił tę sekcję w międzyczasie albo nie masz już uprawnień. Skopiuj swoje zmiany i odśwież stronę.');
  return data.updated_at;
}

export async function loadBannedArtists(): Promise<BannedArtist[]> {
  const { data, error } = await supabase.rpc('get_banned_artists');
  if (error) throw error;
  return data ?? [];
}
