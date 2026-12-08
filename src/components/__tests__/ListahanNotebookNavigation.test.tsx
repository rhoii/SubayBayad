import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import type { ExpenseGroup } from '../../domain/types';
import { AppStateProvider } from '../../state/AppStateProvider';
import { encodeSharePayload, SHARE_HASH_PREFIX } from '../../storage/shareCodec';
import { GROUPS_STORAGE_KEY } from '../../storage/localStore';
import { ListahanNotebookPreview } from '../ListahanNotebookPreview';

function makeGroup(
  id: string,
  name: string,
  updatedAt: string,
  withUnpaid = false,
): ExpenseGroup {
  return {
    id,
    schemaVersion: 1,
    name,
    currency: 'PHP',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt,
    participants: [
      { id: `${id}_p1`, name: 'Rhoi', paymentMethods: [] },
      { id: `${id}_p2`, name: 'Xan', paymentMethods: [] },
    ],
    expenses: withUnpaid
      ? [
          {
            id: `${id}_e1`,
            title: 'Jollibee',
            date: '2026-12-08',
            category: 'Food',
            totalMinor: 20000,
            paidBy: [{ participantId: `${id}_p1`, amountMinor: 20000 }],
            splitMode: 'equal',
            splits: [
              { participantId: `${id}_p1`, value: 1 },
              { participantId: `${id}_p2`, value: 1 },
            ],
          },
        ]
      : [],
    settlementsPaid: [],
  };
}

describe('ListahanNotebookPreview — Navigation & Opening Cover', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '';
  });

  it('shows closed cover once per session, opens on click/Enter/Space, and opens instantly with reduced motion', async () => {
    const user = userEvent.setup();
    const groups = [makeGroup('g1', 'Barkada Trip', '2026-12-08T01:00:00Z', true)];
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
    window.localStorage.setItem('subaybayad.lastGroupId', 'g1');

    // Mock reduced motion so it opens instantly in test
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { unmount } = render(
      <AppStateProvider>
        <ListahanNotebookPreview />
      </AppStateProvider>,
    );

    // Closed cover shown initially
    expect(screen.getByRole('button', { name: /Open SubayBayad notebook/i })).toBeInTheDocument();
    expect(screen.getByText('Tap to open')).toBeInTheDocument();

    // Press Space to open
    await user.keyboard(' ');
    expect(screen.queryByText('Tap to open')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Barkada Trip' })).toBeInTheDocument();
    expect(window.sessionStorage.getItem('subaybayad_book_opened')).toBe('1');

    // Refresh / remount in same session skips cover
    unmount();
    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
      </AppStateProvider>,
    );
    expect(screen.queryByText('Tap to open')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Barkada Trip' })).toBeInTheDocument();

    // Close book link returns to cover
    const leftPage = screen.getByLabelText('Balances and groups');
    await user.click(within(leftPage).getByRole('button', { name: /Close book/i }));
    expect(screen.getByText('Tap to open')).toBeInTheDocument();

    // Reopen returns to the same group
    await user.keyboard('{Enter}');
    expect(screen.queryByText('Tap to open')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Barkada Trip' })).toBeInTheDocument();

    // Open Add expense and type unsaved title -> Close book asks before discarding
    const rightPage = screen.getByLabelText('Expenses');
    await user.click(within(rightPage).getByRole('button', { name: /Add expense/i }));
    await user.type(screen.getByLabelText(/What was it\?/i), 'Jollibee');
    await user.click(within(leftPage).getByRole('button', { name: /Close book/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Discard unsaved expense\?/i)).toBeInTheDocument();

    // Keep editing -> stays open; Escape cancels form; second Escape closes book
    await user.click(screen.getByRole('button', { name: /Keep editing/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText(/What was it\?/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Tap to open')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByText('Tap to open')).toBeInTheDocument();

    window.matchMedia = originalMatchMedia;
  });

  it('skips the cover when opening a shared link', () => {
    const group = makeGroup('g1', 'Shared Barkada', '2026-12-08T01:00:00Z', true);
    const { token } = encodeSharePayload(group);
    window.location.hash = `${SHARE_HASH_PREFIX}${token}`;

    render(<App />);

    expect(screen.queryByText('Tap to open')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Shared Barkada' })).toBeInTheDocument();
  });

  it('shows New group on start when there are no groups', () => {
    window.sessionStorage.setItem('subaybayad_book_opened', '1');
    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
      </AppStateProvider>,
    );

    expect(screen.getAllByLabelText('New group name').length).toBeGreaterThan(0);
    expect(screen.queryByRole('tab', { name: /Balances/i })).not.toBeInTheDocument();
  });

  it('opens the last group used and keeps left-edge tab order stable when switching', async () => {
    window.sessionStorage.setItem('subaybayad_book_opened', '1');
    const user = userEvent.setup();
    const groups = [
      makeGroup('g1', 'Trip One Very Long Name', '2026-12-08T01:00:00Z', true),
      makeGroup('g2', 'Lunch Two', '2026-12-08T02:00:00Z', false),
      makeGroup('g3', 'Coffee Three', '2026-12-08T03:00:00Z', true),
      makeGroup('g4', 'Dinner Four', '2026-12-08T04:00:00Z', false),
      makeGroup('g5', 'Movie Five', '2026-12-08T05:00:00Z', false),
      makeGroup('g6', 'Old Six', '2026-12-01T00:00:00Z', false),
    ];
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
    window.localStorage.setItem('subaybayad.lastGroupId', 'g2');

    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
      </AppStateProvider>,
    );

    // Opens last group used ("Lunch Two")
    expect(
      screen.getByRole('heading', { name: 'Lunch Two' }),
    ).toBeInTheDocument();

    const tablist = screen.getByRole('tablist', { name: /Recent group tabs/i });
    const getGroupTabTitles = () =>
      within(tablist)
        .getAllByRole('tab')
        .filter((el) => el.textContent !== 'All groups')
        .map((el) => el.getAttribute('title'));

    const initialOrder = getGroupTabTitles();
    expect(initialOrder).toHaveLength(5);
    expect(initialOrder).not.toContain('Old Six');
    expect(initialOrder).toContain('Trip One Very Long Name');

    // Click another tab -> order must not jump around
    await user.click(within(tablist).getByTitle('Trip One Very Long Name'));
    expect(getGroupTabTitles()).toEqual(initialOrder);
    expect(screen.getByRole('heading', { name: 'Trip One Very Long Name' })).toBeInTheDocument();
    expect(window.localStorage.getItem('subaybayad.lastGroupId')).toBe('g1');

    // Left page shows balances ("Xan owes Rhoi"), right page shows expenses ("Jollibee")
    const leftPage = screen.getByLabelText('Balances and groups');
    const rightPage = screen.getByLabelText('Expenses');
    expect(within(leftPage).getByText(/Xan owes Rhoi/i)).toBeInTheDocument();
    expect(within(leftPage).getByRole('button', { name: /Share link/i })).toBeInTheDocument();
    expect(within(leftPage).getByRole('button', { name: /^People$/i })).toBeInTheDocument();
    expect(within(rightPage).getByText('Jollibee')).toBeInTheDocument();
    expect(within(rightPage).getByRole('button', { name: /Add expense/i })).toBeInTheDocument();
  });
});
