import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { THEME_STORAGE_KEY } from '../../storage/localStore';

describe('Phase 06 — Theme, Confirmation Dialogs, Keyboard Escape & A11y', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
    window.history.replaceState({}, '', '?view=classic');
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('always uses light mode and sets color-scheme: light even if localStorage has dark', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    document.documentElement.classList.add('dark');

    render(<App />);

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(
      screen.queryByRole('button', {
        name: /Switch to dark mode|Switch to light mode/i,
      }),
    ).not.toBeInTheDocument();
  });

  it('dismisses ShareModal and ExpenseEditor when pressing Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /Load sample group/i }));

    // Open and Escape-dismiss ShareModal
    await user.click(screen.getByRole('button', { name: /^Share$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Open and Escape-dismiss ExpenseEditor
    await user.click(screen.getByRole('button', { name: /^Add expense$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('requires confirmation dialog before deleting a group and supports Cancel & Confirm', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /Load sample group/i }));
    await user.click(screen.getByRole('button', { name: /^Groups$/i }));

    expect(screen.getByRole('heading', { name: /Siargao Weekend/i })).toBeInTheDocument();

    // Click Delete -> Cancel keeps the group
    await user.click(screen.getByRole('button', { name: /Delete Siargao Weekend/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Siargao Weekend/i })).toBeInTheDocument();

    // Click Delete -> Confirm removes the group
    await user.click(screen.getByRole('button', { name: /Delete Siargao Weekend/i }));
    await user.click(screen.getByRole('button', { name: /^Delete group$/i }));
    expect(screen.queryByRole('heading', { name: /Siargao Weekend/i })).not.toBeInTheDocument();
    expect(screen.getByText(/No groups yet/i)).toBeInTheDocument();
  });
});
