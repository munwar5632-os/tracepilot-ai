import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SafeMarkdown } from '@/features/assistant/components/SafeMarkdown';

describe('SafeMarkdown', () => {
  it('renders headings, bold, inline code, lists, and code blocks safely without executing HTML', () => {
    const md = [
      '## Observed Facts',
      '- Service **Orders API** returned `503`',
      '<script>alert("xss")</script>',
      '```sql',
      'SELECT count(*) FROM pg_stat_activity;',
      '```',
    ].join('\n');

    const { container } = render(<SafeMarkdown content={md} />);
    expect(screen.getByText('Observed Facts')).toBeInTheDocument();
    expect(screen.getByText('Orders API')).toBeInTheDocument();
    expect(screen.getByText('503')).toBeInTheDocument();
    expect(screen.getByText('SELECT count(*) FROM pg_stat_activity;')).toBeInTheDocument();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText('<script>alert("xss")</script>')).toBeInTheDocument();
  });
});
