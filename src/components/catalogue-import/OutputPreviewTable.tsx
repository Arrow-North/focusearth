import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FETCH_FAILED, IMAGE_REPO } from '@/lib/catalogue-import/constants';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
/** Product ID plus the three resolved link columns trail the original columns. */
const APPENDED_COUNT = 4;

function OutputCell({ value }: { value: string }) {
  if (value === FETCH_FAILED || value === IMAGE_REPO) {
    return <span className="font-mono text-xs text-destructive">{value}</span>;
  }
  if (/^https?:\/\//i.test(value)) {
    return <a href={value} target="_blank" rel="noreferrer" title={value} className="text-[#3B4A6B] underline">{value}</a>;
  }
  return <>{value}</>;
}

/** The resolved CSV exactly as Download CSV writes it, paged for reading on screen. */
export function OutputPreviewTable({ output }: { output: { headers: string[]; body: string[][] } }) {
  const [page, setPage] = useState(0);
  const { headers, body } = output;
  const firstAppended = headers.length - APPENDED_COUNT;
  const pages = Math.max(1, Math.ceil(body.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  return <Card>
    <CardHeader className="pb-3">
      <CardTitle className="text-base">Resolved CSV ({body.length.toLocaleString()} rows)</CardTitle>
      <p className="text-xs text-muted-foreground">The same rows and columns as Download CSV. Highlighted columns are appended after the original columns.</p>
    </CardHeader>
    <CardContent className="space-y-3">
      {body.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No rows were resolved.</p> : <>
        <div className="w-full overflow-x-auto rounded-md border">
          <table data-output-preview className="w-max min-w-full text-xs">
            <thead className="bg-muted"><tr>
              {headers.map((header, index) => <th key={index} className={cn('whitespace-nowrap px-2 py-2 text-left font-medium', index >= firstAppended && 'bg-[#7BA23F]/15 text-[#5F7F2F]')}>{header || '(unnamed)'}</th>)}
            </tr></thead>
            <tbody>{body.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE).map((row, rowIndex) =>
              <tr key={currentPage * PAGE_SIZE + rowIndex} className="border-t align-top">
                {row.map((value, index) => <td key={index} title={value} className={cn('max-w-[16rem] truncate px-2 py-1', index >= firstAppended && 'bg-[#7BA23F]/5')}><OutputCell value={value} /></td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between gap-2"><Button variant="outline" size="sm" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous rows</Button><span className="text-xs">Rows page {currentPage + 1} of {pages}</span><Button variant="outline" size="sm" disabled={currentPage + 1 >= pages} onClick={() => setPage(currentPage + 1)}>Next rows</Button></div>
      </>}
    </CardContent>
  </Card>;
}
