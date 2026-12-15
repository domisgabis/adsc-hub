import { useState } from 'react';
import { Mic2 } from 'lucide-react';

/**
 * Zdjęcie artysty z zewnętrznego linku; gdy brak linku albo obraz się nie
 * wczyta (np. link wygasł), pokazuje neutralną ikonę.
 */
export function ArtistAvatar({ url, name, className = 'h-10 w-10', rounded = 'rounded-full' }: {
  url: string | null | undefined;
  name: string;
  className?: string;
  rounded?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (url && failedUrl !== url) {
    return (
      <img src={url} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(url)}
        className={`${className} ${rounded} shrink-0 border border-white/10 bg-white/5 object-cover`} />
    );
  }
  return (
    <div className={`${className} ${rounded} flex shrink-0 items-center justify-center bg-gradient-to-br from-violet-500/30 to-cyan-500/30`} aria-hidden>
      <Mic2 className="h-1/2 w-1/2 text-white/80" />
    </div>
  );
}
