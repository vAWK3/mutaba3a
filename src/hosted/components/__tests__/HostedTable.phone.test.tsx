import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HostedTable, type Column } from '../HostedTable';

type Row = { id: string; late: boolean };

describe('HostedTable on a phone (MUT-823)', () => {
  const columns: Column<Row>[] = [
    { key: 'name', phone: 'title', header: 'Name', cell: (r) => r.id },
    { key: 'method', header: 'Method', cell: () => 'cash' },
    { key: 'status', phone: (r) => (r.late ? 'detail' : 'hide'), header: 'Status', cell: () => 'status' },
    { key: 'actions', header: 'Actions', stickyEnd: true, cell: () => 'go' },
  ];

  it('marks each cell with its place in the two lines, per row; an unmarked column is left out', () => {
    render(<HostedTable columns={columns} rows={[{ id: 'late', late: true }, { id: 'fine', late: false }]} rowKey={(r) => r.id} label="t" />);
    const slots = screen.getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.getAttribute('data-phone')));
    expect(slots).toEqual([
      ['title', 'hide', 'detail', 'action'],
      ['title', 'hide', 'hide', 'action'],
    ]);
    expect(screen.getByRole('table')).toHaveClass('hp-stack');
  });

  it('leaves a table with no phone slots as it was', () => {
    render(<HostedTable columns={[{ key: 'a', header: 'A', cell: () => 'a' }]} rows={[{ id: '1', late: false }]} rowKey={(r) => r.id} label="plain" />);
    expect(screen.getByRole('table')).not.toHaveClass('hp-stack');
    expect(screen.getByRole('cell')).not.toHaveAttribute('data-phone');
  });
});
