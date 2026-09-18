/**
 * useRestartKey.test.jsx — R fires the restart, and only R, only when asked.
 *
 * The listener is on the window, so what it must NOT do matters as much as
 * what it does: a Cmd-R that reloaded the page must not also restart, a name
 * typed into the leaderboard box must not, and a screen that is not racing
 * must not be listening at all.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { useRestartKey } from '../../hooks/useRestartKey';

function Racing({ onRestart, active }) {
  useRestartKey(onRestart, { active });
  return <input aria-label="name" />;
}

const press = (key, init = {}) => fireEvent.keyDown(window, { key, ...init });

describe('useRestartKey', () => {
  it('FIRES ON R, either case, and on nothing else', () => {
    const on = vi.fn();
    render(<Racing onRestart={on} active />);
    press('r'); press('R'); press('t'); press('Enter');
    expect(on).toHaveBeenCalledTimes(2);
  });

  it('IGNORES A MODIFIED R - Cmd-R and Ctrl-R are the browser\'s reload', () => {
    const on = vi.fn();
    render(<Racing onRestart={on} active />);
    press('r', { metaKey: true }); press('r', { ctrlKey: true }); press('r', { altKey: true });
    expect(on).not.toHaveBeenCalled();
  });

  it('IGNORES R TYPED INTO A FIELD', () => {
    const on = vi.fn();
    const { getByLabelText } = render(<Racing onRestart={on} active />);
    fireEvent.keyDown(getByLabelText('name'), { key: 'r' });
    expect(on).not.toHaveBeenCalled();
  });

  it('IS NOT LISTENING WHEN INACTIVE, and stops when it becomes so', () => {
    const on = vi.fn();
    const { rerender } = render(<Racing onRestart={on} active={false} />);
    press('r');
    expect(on).not.toHaveBeenCalled();
    rerender(<Racing onRestart={on} active />);
    press('r');
    expect(on).toHaveBeenCalledTimes(1);
    rerender(<Racing onRestart={on} active={false} />);
    press('r');
    expect(on).toHaveBeenCalledTimes(1);
  });

  it('ignores a held key repeating, so one press is one restart', () => {
    const on = vi.fn();
    render(<Racing onRestart={on} active />);
    press('r', { repeat: true });
    expect(on).not.toHaveBeenCalled();
  });
});
