/**
 * "Find on CustomsForge": opens the CustomsForge Ignition search in a new tab
 * and copies the search text, so the user can paste it there, download the
 * song with their own account, and import it here. No automated access to the
 * site (its user agreement forbids unapproved bots and scrapers).
 */
import { useState, type ReactNode } from 'react';
import { LuExternalLink, LuSearch } from 'react-icons/lu';
import { store } from '@/lib/store';
import { cx } from '@/lib/core';

export const CUSTOMSFORGE_SEARCH_URL = 'https://ignition4.customsforge.com/search/advanced';

/** Copy the search text (if any) while the click still counts as a user action. */
function copySearch(query: string) {
  const q = query.trim();
  if (!q || !navigator.clipboard?.writeText) return;
  void navigator.clipboard.writeText(q).then(
    () => store.toast('Search copied', `Paste “${q}” into the CustomsForge search box.`, 'info'),
    () => { /* clipboard not available: the site still opens */ },
  );
}

export function FindOnCustomsForge({ query = '', children, className, testId }: { query?: string; children?: ReactNode; className?: string; testId?: string }) {
  return (
    <a href={CUSTOMSFORGE_SEARCH_URL} target="_blank" rel="noopener noreferrer" onClick={() => copySearch(query)} data-testid={testId}
      className={cx('inline-flex items-center gap-1.5 text-sm font-medium text-accent-300 hover:underline', className)}
      title={query.trim() ? `Opens CustomsForge in a new tab and copies “${query.trim()}”` : 'Opens CustomsForge in a new tab'}>
      {children ?? <>Find on CustomsForge <LuExternalLink size={13} /></>}
    </a>
  );
}

/** Search box for the Import page: type an artist or song, open CustomsForge with it copied. */
export function CustomsForgeSearch() {
  const [q, setQ] = useState('');
  return (
    <div className="card mb-5 flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center" data-testid="customsforge-search">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink-50">Find songs on CustomsForge</div>
        <p className="mt-0.5 text-xs text-ink-400">Opens the CustomsForge song library in a new tab with your search copied: paste it there, download the song (a free CustomsForge account is needed), then drop the file here.</p>
      </div>
      <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); copySearch(q); window.open(CUSTOMSFORGE_SEARCH_URL, '_blank', 'noopener,noreferrer'); }}>
        <label className="sr-only" htmlFor="cf-q">Artist or song</label>
        <input id="cf-q" className="input sm:w-56" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Artist or song" data-testid="customsforge-query" />
        <FindOnCustomsForge query={q} testId="customsforge-open"
          className="h-10 shrink-0 rounded-xl border border-ink-700 bg-ink-800 px-3 text-ink-100 hover:bg-ink-700 hover:no-underline">
          <LuSearch size={14} /> Find <LuExternalLink size={12} className="text-ink-400" />
        </FindOnCustomsForge>
      </form>
    </div>
  );
}
