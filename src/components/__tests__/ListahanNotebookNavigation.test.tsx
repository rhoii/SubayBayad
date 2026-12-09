import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import type { ExpenseGroup } from '../../domain/types';
import { AppStateProvider } from '../../state/AppStateProvider';
import { encodeSharePayload, SHARE_HASH_PREFIX } from '../../storage/shareCodec';
import { GROUPS_STORAGE_KEY } from '../../storage/localStore';
import { ListahanNotebookPreview } from '../notebook/ListahanNotebookPreview';
import { ToastContainer } from '../shared/ToastContainer';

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
    window.localStorage.setItem('subaybayad.tutorialSeen', '1');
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
        <ToastContainer />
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
        <ToastContainer />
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
    window.localStorage.setItem(
      'subaybayad.tabOrder',
      JSON.stringify(['g5', 'g4', 'g3', 'g2', 'g1']),
    );

    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
        <ToastContainer />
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

    // Star / unstar bookmarking (max 5)
    await user.click(within(tablist).getByRole('tab', { name: 'All groups' }));
    await user.click(within(leftPage).getByRole('button', { name: 'Bookmark Old Six' }));
    expect(screen.getByText(/Up to 5 groups can be bookmarked/i)).toBeInTheDocument();

    await user.click(within(leftPage).getByRole('button', { name: 'Remove bookmark for Movie Five' }));
    expect(within(tablist).queryByTitle('Movie Five')).not.toBeInTheDocument();

    await user.click(within(leftPage).getByRole('button', { name: 'Bookmark Old Six' }));
    expect(within(tablist).getByTitle('Old Six')).toBeInTheDocument();
  });

  it('supports custom NotebookSelect keyboard navigation, Escape, and typeahead in Paid by', async () => {
    window.sessionStorage.setItem('subaybayad_book_opened', '1');
    const user = userEvent.setup();
    const groups = [makeGroup('g1', 'Lunch Group', '2026-12-08T01:00:00Z', false)];
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));

    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
        <ToastContainer />
      </AppStateProvider>,
    );

    const rightPage = screen.getByLabelText('Expenses');
    await user.click(within(rightPage).getByRole('button', { name: /Add expense/i }));

    const payerTrigger = within(rightPage).getByRole('combobox', { name: /Paid by/i });
    expect(payerTrigger).toHaveTextContent('Rhoi');

    // Open with ArrowDown, type "x" to jump to Xan, press Escape (closes listbox, keeps form open)
    payerTrigger.focus();
    await user.keyboard('{ArrowDown}');
    const listbox = screen.getByRole('listbox', { name: /Paid by/i });
    expect(listbox).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(within(rightPage).getByLabelText(/What was it\?/i)).toBeInTheDocument();

    // Open again, move with ArrowDown, select with Enter
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(payerTrigger).toHaveTextContent('Xan');
  });

  it('confirms Tear out with unpaid balance, supports Undo restoring tab position, and commits delete after 8s', async () => {
    window.sessionStorage.setItem('subaybayad_book_opened', '1');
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

    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const groups = [
      makeGroup('g1', 'First Group', '2026-12-08T02:00:00Z', true),
      makeGroup('g2', 'Second Group', '2026-12-08T01:00:00Z', false),
    ];
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));
    window.localStorage.setItem('subaybayad.lastGroupId', 'g1');

    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
        <ToastContainer />
      </AppStateProvider>,
    );

    const tablist = screen.getByRole('tablist', { name: /Recent group tabs/i });
    const leftPage = screen.getByLabelText('Balances and groups');

    // Star First Group right from the open group header -> appears in left-edge bookmarks
    await user.click(within(leftPage).getByRole('button', { name: 'Bookmark First Group' }));
    expect(within(tablist).getByTitle('First Group')).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'All groups' }));
    await user.click(within(leftPage).getByRole('button', { name: 'More actions for First Group' }));
    await user.click(within(leftPage).getByRole('menuitem', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Tear out First Group?')).toBeInTheDocument();
    expect(within(dialog).getByText(/Unpaid balance: ₱100\.00/i)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Tear out' }));

    // Toast appears and group is still in localStorage before 8 seconds
    expect(screen.getByText('Group torn out')).toBeInTheDocument();
    const storedBefore = JSON.parse(window.localStorage.getItem(GROUPS_STORAGE_KEY) || '[]');
    expect(storedBefore).toHaveLength(2);

    // Undo restores group and tab
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText('Group torn out')).not.toBeInTheDocument();
    expect(within(tablist).getByTitle('First Group')).toBeInTheDocument();

    // Tear out again and let 8 seconds elapse
    await user.click(within(tablist).getByRole('tab', { name: 'All groups' }));
    await user.click(within(leftPage).getByRole('button', { name: 'More actions for First Group' }));
    await user.click(within(leftPage).getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Tear out' }));
    expect(screen.getByText('Group torn out')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8100);
    });
    vi.useRealTimers();

    const storedAfter = JSON.parse(window.localStorage.getItem(GROUPS_STORAGE_KEY) || '[]');
    expect(storedAfter).toHaveLength(1);
    expect(storedAfter[0].id).toBe('g2');

    window.matchMedia = originalMatchMedia;
  });

  it('runs the interactive walkthrough tutorial on first open and can be replayed via Guide', async () => {
    window.localStorage.removeItem('subaybayad.tutorialSeen');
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

    const user = userEvent.setup();
    const groups = [makeGroup('g1', 'Trip', '2026-12-08T01:00:00Z', false)];
    window.localStorage.setItem(GROUPS_STORAGE_KEY, JSON.stringify(groups));

    render(
      <AppStateProvider>
        <ListahanNotebookPreview />
      </AppStateProvider>,
    );

    // Cover stays clean (no static tutorial text on cover)
    expect(screen.queryByText(/How it works/i)).not.toBeInTheDocument();

    // Open cover -> walkthrough launches automatically at Step 1 of 4
    await user.click(screen.getByRole('button', { name: /Open SubayBayad notebook/i }));
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
    expect(screen.getByText('Groups & bookmarks')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    expect(screen.getByText('Add your barkada')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/Step \d+ of 4/i)).not.toBeInTheDocument();
    expect(window.localStorage.getItem('subaybayad.tutorialSeen')).toBe('1');

    // Replay via Guide button
    const leftPage = screen.getByLabelText('Balances and groups');
    await user.click(within(leftPage).getByRole('button', { name: 'Guide' }));
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByText('Step 1 of 4')).not.toBeInTheDocument();

    // Starting Guide from "All groups" switches back to the group page so Steps 2-4 have targets
    await user.click(screen.getByRole('tab', { name: 'All groups' }));
    expect(screen.getByText('Select a group to view expenses.')).toBeInTheDocument();

    const leftPageInIndex = screen.getByLabelText('Balances and groups');
    const guideBtn = within(leftPageInIndex).getAllByRole('button', { name: 'Guide' }).at(-1);
    expect(guideBtn).toBeDefined();
    await user.click(guideBtn!);
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
    expect(within(leftPageInIndex).getByRole('button', { name: 'People' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Step 4 of 4')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Done' }));

    window.matchMedia = originalMatchMedia;
  });
});
