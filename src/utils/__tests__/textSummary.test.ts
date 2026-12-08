import { describe, expect, it } from 'vitest';
import { createDemoGroup } from '../../storage/demoData';
import { generateChatSummary } from '../textSummary';

describe('generateChatSummary', () => {
  it('formats a concise summary with transfers, payment details, and optional share link', () => {
    const demo = createDemoGroup();
    const summary = generateChatSummary(demo, 'https://subaybayad.app/#s=demo');
    expect(summary).toContain('Siargao Weekend');
    expect(summary).toContain('Transfers:');
    expect(summary).toContain('GCash');
    expect(summary).toContain('https://subaybayad.app/#s=demo');
  });

  it('shows settled message when no transfers are needed', () => {
    const demo = createDemoGroup();
    demo.expenses = [];
    const summary = generateChatSummary(demo);
    expect(summary).toContain('All settled');
  });
});
