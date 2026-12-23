import type { ReactNode } from 'react';

interface DataTableProps {
  children: ReactNode;
  label: string;
  minWidth: number;
  allowPageScroll?: boolean;
}

export function DataTable({ children, label, minWidth, allowPageScroll = false }: DataTableProps) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`w-full max-w-full ${allowPageScroll ? 'overflow-x-auto' : 'max-h-[70vh] overflow-x-auto overflow-y-auto'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700`}
    >
      <table className="w-full table-fixed text-sm" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}
