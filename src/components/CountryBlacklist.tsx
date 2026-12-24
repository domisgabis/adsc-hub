import { useState } from 'react';
import { X } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { inputClass } from '../lib/styles';
import { Card, FeedbackNotice, Flag, type Feedback } from './ui';
import { CountryPicker } from './CountryPicker';
import type { countries } from '../types/database';

/** Kraje, których nie da się wybrać podczas rejestracji (tylko admin). */
export function CountryBlacklist({ initialCountries }: { initialCountries: countries[] }) {
  const [rows, setRows] = useState(initialCountries);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const sorted = [...rows].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
  const blocked = sorted.filter((country) => country.registration_blocked);

  async function setBlocked(country: countries, value: boolean) {
    setSaving(true);
    setFeedback(null);
    const { data, error } = await supabase.from('countries').update({ registration_blocked: value }).eq('id', country.id).select('id');
    setSaving(false);
    if (error || !data?.length) {
      setFeedback({ tone: 'danger', text: error?.message ?? 'Nie zapisano zmiany — listę może edytować tylko admin.' });
      return;
    }
    setRows((items) => items.map((item) => item.id === country.id ? { ...item, registration_blocked: value } : item));
    setFeedback({ tone: 'success', text: value ? `${country.name}: dodano do czarnej listy.` : `${country.name}: usunięto z czarnej listy.` });
  }

  return (
    <Card className="space-y-3">
      <div>
        <h2 className="font-bold text-white">Czarna lista krajów <span className="font-normal text-slate-500">({blocked.length})</span></h2>
        <p className="mt-1 text-xs text-slate-400">Tych krajów nie da się wybrać podczas rejestracji. Osoby, które już je reprezentują, zachowują swój kraj.</p>
      </div>
      {blocked.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {blocked.map((country) => (
            <li key={country.id} className="inline-flex items-center gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 py-1.5 pl-2 pr-1 text-sm text-rose-100">
              <Flag country={country} /> {country.name}
              <button type="button" disabled={saving} onClick={() => void setBlocked(country, false)}
                aria-label={`Usuń z czarnej listy: ${country.name}`} className="rounded p-1 hover:bg-white/10 disabled:opacity-50">
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-slate-400">Lista jest pusta.</p>}
      <div className="max-w-sm">
        <label htmlFor="blacklist-country" className="mb-1 block text-xs font-semibold text-slate-300">Dodaj kraj do listy</label>
        <CountryPicker id="blacklist-country" countryList={sorted.filter((country) => !country.registration_blocked)} value="" disabled={saving}
          emptyText="Nie ma takiego kraju albo jest już na czarnej liście."
          onChange={(countryId) => {
            const country = rows.find((item) => String(item.id) === countryId);
            if (country) void setBlocked(country, true);
          }}
          className={`w-full ${inputClass}`} />
      </div>
      <FeedbackNotice feedback={feedback} />
    </Card>
  );
}
