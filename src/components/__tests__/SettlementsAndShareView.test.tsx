import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { createDemoGroup } from '../../storage/demoData';
import { encodeSharePayload } from '../../storage/shareCodec';

describe('Phase 05 — Balances, ShareModal & ShareView', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
    window.history.replaceState({}, '', '?view=classic');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('toggles transfer paid status, opens ShareModal, and previews shared view', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Load sample group
    await user.click(screen.getByRole('button', { name: /Load sample group/i }));

    // Go to Balances tab
    await user.click(screen.getByRole('tab', { name: /Balances/i }));
    expect(screen.getByRole('heading', { name: /Transfers/i })).toBeInTheDocument();
    expect(screen.getByText(/0 of/i)).toBeInTheDocument();

    // Mark first transfer as paid
    const markPaidButtons = screen.getAllByRole('button', { name: /Mark paid/i });
    expect(markPaidButtons.length).toBeGreaterThan(0);
    await user.click(markPaidButtons[0]!);
    expect(screen.getByText(/1 of/i)).toBeInTheDocument();

    // Open Share modal
    await user.click(screen.getByRole('button', { name: /^Share$/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    const urlInput = screen.getByLabelText(/Share link/i) as HTMLInputElement;
    expect(urlInput.value).toContain('#s=');

    const summaryTextarea = screen.getByLabelText(/Text summary/i) as HTMLTextAreaElement;
    expect(summaryTextarea.value).toContain('Siargao Weekend');

    // Click Preview shared view
    await user.click(screen.getByRole('button', { name: /Preview shared view/i }));
    expect(screen.getByText(/Shared group/i)).toBeInTheDocument();
  });

  it('opens a valid #s= link, filters by person, and saves a copy without losing local groups', async () => {
    const user = userEvent.setup();
    const demo = createDemoGroup();
    const { token } = encodeSharePayload(demo);
    window.location.hash = `#s=${token}`;

    render(<App />);

    expect(screen.getByText(/Shared group/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Siargao Weekend/i })).toBeInTheDocument();

    // Tap "Kyla" pill to see just her share
    await user.click(screen.getByRole('button', { name: 'Kyla' }));
    expect(screen.getByText(/Kyla's expenses/i)).toBeInTheDocument();

    // Save copy
    await user.click(screen.getByRole('button', { name: /Save copy/i }));
    expect(screen.getByRole('button', { name: /^Share$/i })).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('renders a friendly recovery card on corrupted #s= link without crashing', async () => {
    const user = userEvent.setup();
    window.location.hash = '#s=corrupted_broken_token_123';

    render(<App />);

    expect(screen.getByText(/Could not open link/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Go to Groups/i }));
    expect(screen.getByRole('heading', { name: /^Groups$/i })).toBeInTheDocument();
  });

  it('renders XSS-like group names safely as literal text in ShareView (audit check)', () => {
    const demo = createDemoGroup();
    demo.name = '<img src=x onerror=alert(1)>';
    const { token } = encodeSharePayload(demo);
    window.location.hash = `#s=${token}`;

    render(<App />);
    expect(screen.getByRole('heading', { name: '<img src=x onerror=alert(1)>' })).toBeInTheDocument();
  });
});
