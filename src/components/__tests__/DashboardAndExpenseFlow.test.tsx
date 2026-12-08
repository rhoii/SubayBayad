import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';

describe('Phase 04 — Dashboard, People & Expense Editor Flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = '';
    window.history.replaceState({}, '', '?view=classic');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('creates a group, adds people, blocks duplicate names, logs an equal expense, and blocks removing someone in an expense', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Create a group
    await user.click(screen.getByRole('button', { name: /New group/i }));
    await user.type(screen.getByLabelText(/Group name/i), 'Baguio Roadtrip');
    await user.click(screen.getByRole('button', { name: /^Create group$/i }));

    expect(screen.getByRole('heading', { name: 'Baguio Roadtrip' })).toBeInTheDocument();

    // Prompted to add people before logging expenses
    expect(screen.getByText(/Add people first/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Add people$/i }));

    // Add Ana and Ben
    const personInput = screen.getByLabelText(/Add person/i);
    await user.type(personInput, 'Ana');
    await user.click(screen.getByRole('button', { name: /^Add person$/i }));

    await user.type(personInput, 'Ben');
    await user.click(screen.getByRole('button', { name: /^Add person$/i }));

    // Duplicate name blocked (case-insensitive)
    await user.type(personInput, 'ana');
    await user.click(screen.getByRole('button', { name: /^Add person$/i }));
    expect(screen.getByText(/already in this group/i)).toBeInTheDocument();

    // Switch to Expenses tab and add an equal expense
    await user.click(screen.getByRole('tab', { name: /Expenses/i }));
    await user.click(screen.getByRole('button', { name: /^Add expense$/i }));

    await user.type(screen.getByLabelText(/Title/i), 'Gas & Toll');
    await user.type(screen.getByLabelText(/Total Amount/i), '1500');
    await user.click(screen.getByRole('button', { name: /^Save Expense$/i }));

    expect(screen.getByText('Gas & Toll')).toBeInTheDocument();
    expect(screen.getAllByText('₱1,500.00').length).toBeGreaterThanOrEqual(1);

    // Go back to People tab and try removing Ana (used in expense -> blocked)
    await user.click(screen.getByRole('tab', { name: /People/i }));
    await user.click(screen.getByRole('button', { name: /Remove Ana/i }));
    expect(screen.getByText(/Cannot remove Ana/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ana' })).toBeInTheDocument();
  });

  it('prevents invalid exact split and supports itemized expense with service charge', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Load sample group (already has 4 people)
    await user.click(screen.getByRole('button', { name: /Load sample group/i }));
    await user.click(screen.getByRole('button', { name: /^Add expense$/i }));

    // Try invalid exact split
    await user.type(screen.getByLabelText(/Title/i), 'Bad Exact');
    await user.type(screen.getByLabelText(/Total Amount/i), '500');
    await user.click(screen.getByRole('tab', { name: 'Exact' }));
    await user.type(screen.getByLabelText('Bea'), '100');
    await user.click(screen.getByRole('button', { name: /^Save Expense$/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/Exact split amounts must add up/i);

    // Switch to Itemized mode and save valid receipt
    await user.click(screen.getByRole('tab', { name: 'Itemized' }));
    await user.clear(screen.getByLabelText(/Title/i));
    await user.type(screen.getByLabelText(/Title/i), 'Cafe Brunch');
    await user.type(screen.getByLabelText(/Item 1 name/i), 'Pancakes');
    await user.type(screen.getByLabelText(/Item 1 price/i), '400');
    await user.type(screen.getByLabelText(/Service Charge/i), '40');
    await user.click(screen.getByRole('button', { name: /^Save Expense$/i }));

    expect(screen.getByText('Cafe Brunch')).toBeInTheDocument();
    expect(screen.getByText('₱440.00')).toBeInTheDocument();
  });
});
