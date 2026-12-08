import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('App smoke test', () => {
  it('renders SubayBayad notebook cover by default', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: /Open SubayBayad notebook/i })).toBeInTheDocument();
  });
});
