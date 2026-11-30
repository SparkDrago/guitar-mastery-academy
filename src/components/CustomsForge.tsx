/**
 * "Find on CustomsForge": opens the CustomsForge Ignition search for a song in
 * a new tab, where the user downloads it with their own account and then
 * imports it here. No automated access to the site (its user agreement
 * forbids unapproved bots and scrapers): this is an ordinary link.
 */
import { useState, type ReactNode } from 'react';
import { LuExternalLink, LuSearch } from 'react-icons/lu';
import { cx } from '@/lib/core';

export const CUSTOMSFORGE_SEARCH_URL = 'https://ignition4.customsforge.com/search/advanced';

/** Search page for a query, e.g. …/search/advanced?query=kill+the+pain (no query: the search page itself). */
export function customsForgeSearchUrl(query = ''): string {
  const q = query.trim().replace(/\s+/g, ' ');
  return q ? `${CUSTOMSFORGE_SEARCH_URL}?${new URLSearchParams({ query: q }).toString()}` : CUSTOMSFORGE_SEARCH_URL;
}

export function FindOnCustomsForge({ query = '', children, className, testId }: { query?: string; children?: ReactNode; className?: string; testId?: string }) {
  const q = query.trim();
  return (
    <a href={customsForgeSearchUrl(q)} target="_blank" rel="noopener noreferrer" data-testid={testId}
      className={cx('inline-flex items-center gap-1.5 text-sm font-medium text-accent-300 hover:underline', className)}
      title={q ? `Search CustomsForge for “${q}” (opens in a new tab)` : 'Open the CustomsForge search (new tab)'}>
      {children ?? <>Find on CustomsForge <LuExternalLink size={13} /></>}
    </a>
  );
}

/** Search box for the Import page: type an artist or song and open the CustomsForge results. */
export function CustomsForgeSearch() {
  const [q, setQ] = useState('');
  return (
    <div className="card mb-5 flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center" data-testid="customsforge-search">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink-50">Find songs on CustomsForge</div>
        <p className="mt-0.5 text-xs text-ink-400">Opens the CustomsForge results for your search in a new tab. Download the song there (a free CustomsForge account is needed), then drop the file here.</p>
      </div>
      <form className="flex w-full gap-2 sm:w-auto" onSubmit={(e) => { e.preventDefault(); window.open(customsForgeSearchUrl(q), '_blank', 'noopener,noreferrer'); }}>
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
