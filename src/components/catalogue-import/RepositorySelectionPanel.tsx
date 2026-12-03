import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ImportAssetCandidate } from '@/components/shared/ImportAssetCandidate';
import { FIELD_LABELS } from '@/lib/catalogue-import/constants';
import { CheckCircle2, ChevronDown } from 'lucide-react';
import { repositoryNeedsChoice, type RepositoryLink, type RepositoryReview } from '@/lib/catalogue-import/repository-review';
import { cn } from '@/lib/utils';
import type { useCatalogueImport } from '@/hooks/use-catalogue-import';

type Importer = ReturnType<typeof useCatalogueImport>;
const PAGE_SIZE = 5;
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const SUMMARY_HEADERS = {
  code: ['ordercode', 'sku', 'partnumber', 'modelnumber', 'catalognumber', 'catalogueno', 'productcode'],
  maker: ['manufacturer', 'brand', 'supplier'],
  description: ['productdescription', 'description', 'productname', 'name', 'title'],
};

/** Identify a row by its own product fields, falling back to its first plain-text cells. */
function rowSummary(headers: string[], cells: string[]) {
  const normalized = headers.map(normalize);
  const pick = (names: string[]) => {
    const column = normalized.findIndex(header => names.some(name => header === name || header.startsWith(name)));
    return column < 0 ? '' : (cells[column] ?? '').trim();
  };
  const code = pick(SUMMARY_HEADERS.code);
  const details = [pick(SUMMARY_HEADERS.maker), pick(SUMMARY_HEADERS.description)].filter(Boolean);
  if (code || details.length) return { title: code || details.shift()!, details };
  const plain = cells.map(cell => cell.trim()).filter(cell => cell && !/^(?:https?:|www\.|=HYPERLINK)/i.test(cell));
  return { title: plain[0] ?? '', details: plain.slice(1, 3) };
}

function fieldStatus(review?: RepositoryReview) {
  if (review?.declined) return { done: true, text: 'None' };
  const selected = review?.candidates.find(candidate => candidate.id === review.selectedId);
  if (selected) return { done: true, text: selected.name };
  return { done: false, text: review?.error && review.discovered ? 'Unavailable' : review?.discovered ? 'Choose a file' : 'Loading…' };
}

export function RepositorySelectionPanel({ importer }: { importer: Importer }) {
  const [page, setPage] = useState(0);
  const links = importer.repositoryLinks;
  if (!links.length) return null;
  // Links are ordered by row, so consecutive links share a product card.
  const groups: RepositoryLink[][] = [];
  for (const link of links) {
    if (groups.at(-1)?.[0].rowIndex === link.rowIndex) groups.at(-1)!.push(link);
    else groups.push([link]);
  }
  const pages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  return <Card>
    <CardHeader><CardTitle className="text-base">Choose files from collections</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm text-muted-foreground">Each product lists its collection hyperlinks together. Choose one file for each hyperlink, or None of these to leave that output field empty. Each field has its own choice, even when the collection URL is shared. Public Dropbox folders include eligible files in nested folders.</p>
      <p role="status" className="text-sm">{importer.repositoryChoicesNeeded} collection fields still need a choice.{importer.discoveringRepositories ? ' Loading linked files… You can choose files as they appear.' : ''}</p>
      <Button variant="outline" disabled={importer.discoveringRepositories} onClick={() => importer.discoverRepositories()}>Refresh collection files</Button>
      {groups.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE).map(group => <ProductGroup key={group[0].rowIndex} group={group} importer={importer} />)}
      <div className="flex items-center justify-between gap-2"><Button variant="outline" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous products</Button><span className="text-xs">Page {currentPage + 1} of {pages} · {groups.length} products</span><Button variant="outline" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next products</Button></div>
    </CardContent>
  </Card>;
}

function ProductGroup({ group, importer }: { group: RepositoryLink[]; importer: Importer }) {
  const { rowIndex, sourceRow } = group[0];
  const summary = rowSummary(importer.table?.headers ?? [], importer.table?.rows[rowIndex] ?? []);
  const remaining = group.filter(link => repositoryNeedsChoice(importer.repositoryReviews[link.key])).length;
  const choicesLocked = importer.phase === 'processing' || importer.phase === 'paused';
  // Products that are already decided start collapsed, including when paging back to them.
  const [open, setOpen] = useState(remaining > 0);
  return <details data-repository-row={rowIndex} open={open} onToggle={event => setOpen(event.currentTarget.open)} className={cn('group overflow-hidden rounded-lg border-2 border-l-8', remaining ? 'border-[#F5A623]' : 'border-[#7BA23F]')}>
    <summary className={cn('cursor-pointer list-none space-y-2 p-4 group-open:border-b-2 [&::-webkit-details-marker]:hidden', remaining ? 'border-[#F5A623] bg-[#F5A623]/15' : 'border-[#7BA23F] bg-[#7BA23F]/15')}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <ChevronDown aria-hidden className="mt-0.5 h-4 w-4 shrink-0 -rotate-90 transition-transform group-open:rotate-0" />
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{summary.title || `Row ${sourceRow}`}</h3>
            {summary.details.length > 0 && <p className="truncate text-xs text-muted-foreground">{summary.details.join(' · ')}</p>}
            <p className="font-mono text-[11px] text-muted-foreground">CSV row {sourceRow}</p>
          </div>
        </div>
        <span data-choice-status={remaining ? 'pending' : 'complete'} className={cn('flex shrink-0 items-center gap-1 text-xs font-medium', remaining ? 'text-[#A87110]' : 'text-[#5F7F2F]')}>{!remaining && <CheckCircle2 aria-hidden className="h-4 w-4" />}{remaining ? `${group.length - remaining} of ${group.length} chosen` : 'All fields chosen'}</span>
      </div>
      <ul className="flex flex-wrap gap-2">{group.map(link => {
        const status = fieldStatus(importer.repositoryReviews[link.key]);
        return <li key={link.key} className={cn('max-w-full truncate rounded-full border bg-background px-2 py-0.5 text-xs', status.done ? 'border-[#7BA23F] text-[#5F7F2F]' : 'border-[#F5A623] text-[#A87110]')}>{FIELD_LABELS[link.field]}: {status.text}</li>;
      })}</ul>
    </summary>
    <div className="divide-y bg-background">{group.map(link => {
      const review = importer.repositoryReviews[link.key];
      return <section key={link.key} data-repository-key={link.key} aria-label={`Collection row ${sourceRow} ${FIELD_LABELS[link.field]}`} className="space-y-3 p-4">
        <h4 className="text-sm font-medium">{FIELD_LABELS[link.field]}</h4>
        <p className="break-all text-xs text-muted-foreground">{link.url}</p>
        <p className="text-sm">{review?.declined ? 'None selected. This output field will be empty.' : review?.selectedId ? `Selected: ${review.candidates.find(candidate => candidate.id === review.selectedId)?.name}` : 'Choose a file or None of these before importing.'}</p>
        {!review?.declined && review?.error && <p role="alert" className="text-sm text-destructive">{review.error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant={review?.declined ? 'default' : 'outline'} aria-pressed={Boolean(review?.declined)} aria-label={`None of these for row ${sourceRow} ${FIELD_LABELS[link.field]}`} disabled={choicesLocked} onClick={() => importer.chooseRepositoryFile(link.key)}>None of these</Button>
          <Button size="sm" variant="ghost" disabled={importer.discoveringRepositories} onClick={() => importer.discoverRepositories(link.key)}>Retry discovery</Button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{review?.candidates.map(candidate => <ImportAssetCandidate key={candidate.id} candidate={candidate} selected={review.selectedId === candidate.id && !review.declined} disabled={choicesLocked} assetCache={importer.assetCache} onSelect={() => importer.chooseRepositoryFile(link.key, candidate.id)} />)}</div>
      </section>;
    })}</div>
  </details>;
}
