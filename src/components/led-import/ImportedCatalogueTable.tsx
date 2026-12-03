import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { useSupplierCatalogueImport } from '@/hooks/use-supplier-catalogue-import';
import type { ImportedLinks } from '@/types/supplier-catalogue-import';

const LINK_COLUMNS: { field: keyof ImportedLinks; label: string }[] = [
  { field: 'productImage', label: 'Updated Product Image Hyperlink' },
  { field: 'productSpecifications', label: 'Updated Specifications Hyperlink' },
  { field: 'installationInstructions', label: 'Updated Installation Instructions Hyperlink' },
];
const PAGE_SIZE = 25;

/** The uploaded CSV as parsed, followed by the storage URLs saved for each imported row. */
export function ImportedCatalogueTable({ importer }: { importer: ReturnType<typeof useSupplierCatalogueImport> }) {
  const { headers, rows, importedLinks } = importer;
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  return <Card>
    <CardHeader className="pb-3"><CardTitle className="text-lg">Imported catalogue with updated hyperlinks</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Original CSV columns, followed by the saved file links. Link cells stay empty for rows that were skipped or have not been imported, and for fields left empty with None.</p>
      {importedLinks.loading && <p role="status" className="text-sm">Loading saved file links…</p>}
      {importedLinks.error && <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive"><span>Could not load saved file links: {importedLinks.error}</span><Button size="sm" variant="outline" disabled={importedLinks.loading} onClick={() => void importer.loadImportedLinks()}>Retry</Button></div>}
      <div className="overflow-x-auto rounded-md border">
        <table className="min-w-full text-xs">
          <thead className="bg-muted"><tr>
            <th className="px-2 py-2 text-left font-medium whitespace-nowrap">CSV row</th>
            {headers.map(header => <th key={header} className="px-2 py-2 text-left font-medium whitespace-nowrap">{header}</th>)}
            {LINK_COLUMNS.map(column => <th key={column.field} className="px-2 py-2 text-left font-medium whitespace-nowrap bg-primary/10">{column.label}</th>)}
          </tr></thead>
          <tbody>{rows.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE).map(({ row }) => {
            const links = importedLinks.byRow[row.id];
            return <tr key={row.id} className="border-t align-top">
              <td className="px-2 py-1 text-muted-foreground">{row.rowNumber}</td>
              {headers.map(header => <td key={header} className="px-2 py-1 max-w-xs truncate" title={row.sourceValues[header]}>{row.sourceValues[header]}</td>)}
              {LINK_COLUMNS.map(column => <td key={column.field} className="px-2 py-1 max-w-xs truncate bg-primary/5">{links?.[column.field] ? <a href={links[column.field]} target="_blank" rel="noreferrer" className="text-primary underline" title={links[column.field]}>{links[column.field]}</a> : null}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <div className="flex items-center justify-between"><Button variant="outline" size="sm" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous rows</Button><span className="text-sm">Rows page {currentPage + 1} of {pages}</span><Button variant="outline" size="sm" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next rows</Button></div>
    </CardContent>
  </Card>;
}
