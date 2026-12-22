import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  className?: string;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T extends { id: string }> {
  columns: DataTableColumn<T>[];
  rows: T[];
  caption?: string;
  emptySlot?: ReactNode;
  className?: string;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  caption,
  emptySlot,
  className,
}: DataTableProps<T>) {
  if (rows.length === 0 && emptySlot) {
    return <>{emptySlot}</>;
  }

  return (
    <div
      className={cn(
        'w-full overflow-x-auto rounded-lg border border-border-subtle bg-surface',
        className,
      )}
    >
      <table className="w-full min-w-[540px] border-collapse text-left text-xs">
        {caption ? <caption className="sr-only">{caption}</caption> : null}
        <thead>
          <tr className="border-b border-border-subtle bg-elevated/60">
            {columns.map((col) => (
              <th
                key={col.key}
                scope="col"
                className={cn(
                  'whitespace-nowrap px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-fg-secondary',
                  col.className,
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle">
          {rows.map((row) => (
            <tr key={row.id} className="transition-colors duration-150 hover:bg-elevated/40">
              {columns.map((col) => (
                <td key={col.key} className={cn('px-4 py-3 align-middle text-fg', col.className)}>
                  {col.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
