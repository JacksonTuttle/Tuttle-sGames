import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ReconnectOverlay from '../../../components/game/ReconnectOverlay';

describe('ReconnectOverlay', () => {
  it('renders the takeover message', () => {
    render(<ReconnectOverlay onReconnect={() => {}} />);
    expect(screen.getByText('AI took your spot')).toBeInTheDocument();
    expect(screen.getByText(/You were away too long/)).toBeInTheDocument();
  });

  it('calls onReconnect when the button is clicked', () => {
    const onReconnect = vi.fn();
    render(<ReconnectOverlay onReconnect={onReconnect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(onReconnect).toHaveBeenCalledTimes(1);
  });
});
