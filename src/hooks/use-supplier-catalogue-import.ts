import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { parseCatalogueFile } from '@/lib/led-import/catalogue-parser';
import { catalogueRequest, fileBase64 } from '@/lib/led-import/catalogue-api';
import { ImportAssetCache, assetLinkKey } from '@/lib/led-import/asset-cache';
import { omittedFields, rowBlockers, validateManualImage, type DuplicateMatch, type RowReview } from '@/lib/led-import/import-review';
import type { ImportedLinks } from '@/types/supplier-catalogue-import';

export function useSupplierCatalogueImport() {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<RowReview[]>([]);
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [importedLinks, setImportedLinks] = useState<{ byRow: Record<string, ImportedLinks>; loading: boolean; error?: string }>({ byRow: {}, loading: false });
  const [companyId, setCompanyId] = useState<number>();
  const [busy, setBusy] = useState<'parsing' | 'discovering' | 'importing' | null>(null);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [error, setError] = useState<string>();
  const importId = useRef(crypto.randomUUID());
  const active = useRef(false);
  const assetCache = useRef<ImportAssetCache>();
  if (!assetCache.current) assetCache.current = new ImportAssetCache(catalogueRequest);

  function updateRow(id: string, patch: Partial<RowReview>) {
    setRows(current => current.map(item => item.row.id === id ? { ...item, ...patch, error: undefined } : item));
  }
  async function parse(file: File, supplierId: number) {
    if (active.current) return;
    active.current = true;
    setBusy('parsing'); setError(undefined); setRows([]); setImportedLinks({ byRow: {}, loading: false }); assetCache.current.clear();
    importId.current = crypto.randomUUID();
    try {
      const files = await parseCatalogueFile(file);
      const parsed = files.flatMap(item => item.rows);
      setHeaders(files[0]?.headers ?? []);
      const identifiable = parsed.filter(row => row.orderCode.trim() && row.orderCode.length <= 255);
      if (!parsed.length) throw new Error('This file contains no product rows. Choose a populated catalogue CSV.');
      const matches = new Map<string, DuplicateMatch[]>();
      for (let i = 0; i < identifiable.length; i += 100) {
        const result = await catalogueRequest<{ duplicates: { rowId: string; matches: DuplicateMatch[] }[] }>({
          action: 'duplicates', companyId: supplierId,
          rows: identifiable.slice(i, i + 100).map(row => ({ rowId: row.id, category: row.category, orderCode: row.orderCode })),
        });
        result.duplicates.forEach(item => matches.set(item.rowId, item.matches));
      }
      setRows(parsed.map(row => ({ row, matches: matches.get(row.id) ?? [], decision: matches.get(row.id)?.length ? 'unresolved' : 'create', links: {} })));
      setFileName(file.name); setCompanyId(supplierId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not prepare this catalogue.'); }
    finally { active.current = false; setBusy(null); }
  }
  async function discover(rowId?: string) {
    if (active.current) return;
    active.current = true; setBusy('discovering'); setError(undefined);
    const selected = rows.filter(item => !item.outcome && item.decision !== 'skip' && (!rowId || item.row.id === rowId));
    // Refresh each distinct link once, even if this row uses it in all columns.
    if (rowId) {
      const refreshed = new Set<string>();
      for (const item of selected) for (const link of item.row.links) {
        const key = assetLinkKey(link.url);
        if (!refreshed.has(key)) { assetCache.current.invalidate(link.url); refreshed.add(key); }
      }
    }
    setProgress({ completed: 0, total: selected.length });
    try {
      for (const [index, item] of selected.entries()) {
        for (const link of item.row.links) {
          if (link.kind === 'image' && item.manualImage) continue;
          try {
            const discovery = await assetCache.current.discover(link.url, link.kind);
            setRows(current => current.map(value => {
              if (value.row.id !== item.row.id) return value;
              const previous = value.links[link.id];
              const declined = Boolean(previous?.declined || (link.kind === 'image' && value.imageOmitted));
              const selectedId = declined ? undefined
                : discovery.candidates.some(candidate => candidate.id === previous?.selectedId) ? previous?.selectedId
                : discovery.sourceType === 'file' && discovery.candidates.length === 1 ? discovery.candidates[0].id : undefined;
              return { ...value, links: { ...value.links, [link.id]: {
                ...discovery, discovered: true, declined, selectedId,
                error: discovery.candidates.length ? undefined : `No eligible ${link.kind === 'image' ? 'image' : 'file'} is available for import.`,
              } } };
            }));
          } catch (e) {
            const message = e instanceof Error ? e.message : 'Linked files are not available for import.';
            setRows(current => current.map(value => value.row.id === item.row.id ? { ...value, links: { ...value.links, [link.id]: { discovered: true, candidates: [], declined: value.links[link.id]?.declined || (link.kind === 'image' && value.imageOmitted), error: message } } } : value));
          }
        }
        setProgress({ completed: index + 1, total: selected.length });
      }
    } finally { active.current = false; setBusy(null); }
  }
  function selectCandidate(rowId: string, linkId: string, candidateId: string) {
    setRows(current => current.map(item => item.row.id === rowId ? {
      ...item, error: undefined,
      manualImage: item.row.links.find(link => link.id === linkId)?.kind === 'image' ? undefined : item.manualImage,
      imageOmitted: item.row.links.find(link => link.id === linkId)?.kind === 'image' ? false : item.imageOmitted,
      links: { ...item.links, [linkId]: { ...item.links[linkId], selectedId: candidateId, declined: false } },
    } : item));
  }
  function declineCandidate(rowId: string, linkId: string) {
    setRows(current => current.map(item => {
      if (item.row.id !== rowId) return item;
      const image = item.row.links.find(link => link.id === linkId)?.kind === 'image';
      return { ...item, error: undefined, manualImage: image ? undefined : item.manualImage,
        imageOmitted: image ? true : item.imageOmitted,
        links: { ...item.links, [linkId]: { ...item.links[linkId], selectedId: undefined, declined: true } },
      };
    }));
  }
  function omitImage(rowId: string) {
    setRows(current => current.map(item => item.row.id !== rowId ? item : {
      ...item, error: undefined, imageOmitted: true, manualImage: undefined,
      links: Object.fromEntries(Object.entries(item.links).map(([id, state]) => [id,
        item.row.links.find(link => link.id === id)?.kind === 'image' ? { ...state, selectedId: undefined, declined: true } : state,
      ])),
    }));
  }
  function manualImage(rowId: string, file?: File) {
    const issue = file && validateManualImage(file);
    if (issue) { setError(issue); return; }
    setRows(current => current.map(item => item.row.id !== rowId ? item : {
      ...item, error: undefined, manualImage: file, imageOmitted: file ? false : item.imageOmitted,
      links: file ? Object.fromEntries(Object.entries(item.links).map(([id, state]) => [id,
        item.row.links.find(link => link.id === id)?.kind === 'image' ? { ...state, selectedId: undefined, declined: false } : state,
      ])) : item.links,
    }));
    setError(undefined);
  }
  async function commit() {
    if (active.current || !companyId || rows.some(row => rowBlockers(row, rows).length)) return;
    active.current = true; setBusy('importing'); setError(undefined);
    const pending = rows.filter(row => !row.outcome);
    let saved = rows.some(row => row.outcome === 'created' || row.outcome === 'updated');
    setProgress({ completed: 0, total: pending.length });
    try {
      for (const [index, item] of pending.entries()) {
        if (item.decision === 'skip') {
          updateRow(item.row.id, { outcome: 'skipped' });
          setProgress({ completed: index + 1, total: pending.length });
          continue;
        }
        try {
          const match = item.matches.find(value => value.id === item.existingProductId);
          const image = item.manualImage;
          const omitted = omittedFields(item);
          const result = await catalogueRequest<{ status: 'created' | 'updated' | 'skipped' }>({
            action: 'commit', importId: importId.current, rowId: item.row.id, companyId,
            category: item.row.category, orderCode: item.row.orderCode,
            details: { ...item.row.details, sourceValues: item.row.sourceValues, sourceFile: fileName, sourceRow: item.row.rowNumber },
            sourceLinks: item.row.links,
            decision: item.decision, existingProductId: match?.id, existingUpdatedAt: match?.updatedAt,
            attachments: item.row.links.filter(link => !(image && link.kind === 'image') && !omitted.includes(link.detailKey)).map(link => ({ field: link.detailKey, candidateId: item.links[link.id].selectedId })),
            omittedFields: omitted,
            manualImage: image ? { name: image.name, mimeType: image.type, base64: await fileBase64(image) } : undefined,
          });
          updateRow(item.row.id, { outcome: result.status });
          if (result.status !== 'skipped') saved = true;
        } catch (e) {
          const message = e instanceof Error ? e.message : 'Import failed. You can retry this row.';
          setRows(current => current.map(value => value.row.id === item.row.id ? { ...value, error: message } : value));
        }
        setProgress({ completed: index + 1, total: pending.length });
      }
      await queryClient.invalidateQueries({ queryKey: ['products'] });
    } finally { active.current = false; setBusy(null); }
    if (saved) await loadImportedLinks();
  }
  /** Fetch the public storage URL of every file saved by this import. */
  async function loadImportedLinks() {
    const id = importId.current;
    setImportedLinks(current => ({ ...current, loading: true, error: undefined }));
    try {
      const result = await catalogueRequest<{ rows: { rowId: string; links: ImportedLinks }[] }>({ action: 'import-links', importId: id });
      if (importId.current === id) setImportedLinks({ byRow: Object.fromEntries(result.rows.map(row => [row.rowId, row.links])), loading: false });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not load the saved file links.';
      if (importId.current === id) setImportedLinks(current => ({ ...current, loading: false, error: message }));
    }
  }
  function reset() {
    if (active.current) return;
    setRows([]); setFileName(''); setHeaders([]); setImportedLinks({ byRow: {}, loading: false }); setCompanyId(undefined); setError(undefined); assetCache.current.clear();
  }
  return { rows, fileName, headers, importedLinks, loadImportedLinks, companyId, busy, progress, error, parse, discover, updateRow, selectCandidate, declineCandidate, omitImage, manualImage, commit, reset, assetCache: assetCache.current };
}
