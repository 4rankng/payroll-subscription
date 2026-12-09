import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRadixOverlaySentinel } from './useRadixOverlaySentinel';

function addStuckPortal(dialogState: 'closed' | 'open' = 'closed'): HTMLElement {
  const portal = document.createElement('div');
  portal.setAttribute('data-radix-portal', '');
  const dialog = document.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('data-state', dialogState);
  portal.append(dialog);
  document.documentElement.append(portal);
  return portal;
}

function lockBody() {
  document.body.setAttribute('data-scroll-locked', '');
  document.body.style.pointerEvents = 'none';
  document.body.style.overflow = 'hidden';
}

describe('Radix overlay sentinel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    document.body.removeAttribute('data-scroll-locked');
    document.body.style.pointerEvents = '';
    document.body.style.overflow = '';
    document.querySelectorAll('[data-radix-portal]').forEach((p) => p.remove());
    vi.useRealTimers();
  });

  it('releases a body lock left behind after every dialog is gone', () => {
    lockBody();
    renderHook(() => useRadixOverlaySentinel());
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(document.body.hasAttribute('data-scroll-locked')).toBe(false);
    expect(document.body.style.pointerEvents).toBe('');
    expect(document.body.style.overflow).toBe('');
  });

  it('hides a stuck closed portal only after the grace period, then keeps it hidden', () => {
    const portal = addStuckPortal('closed');
    renderHook(() => useRadixOverlaySentinel());
    act(() => {
      vi.advanceTimersByTime(400);
    });
    // Within the exit-animation grace period the portal must stay alone.
    expect(portal.style.visibility).toBe('');
    act(() => {
      vi.advanceTimersByTime(1200);
    });
    expect(portal.style.visibility).toBe('hidden');
    expect(portal.style.pointerEvents).toBe('none');
  });

  it('does nothing while a dialog is open', () => {
    lockBody();
    const portal = addStuckPortal('open');
    renderHook(() => useRadixOverlaySentinel());
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(document.body.hasAttribute('data-scroll-locked')).toBe(true);
    expect(document.body.style.pointerEvents).toBe('none');
    expect(portal.style.visibility).toBe('');
  });

  it('unhides a hidden portal once its dialog opens again', () => {
    const portal = addStuckPortal('closed');
    renderHook(() => useRadixOverlaySentinel());
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(portal.style.visibility).toBe('hidden');
    const dialog = portal.querySelector('[role="dialog"]');
    dialog?.setAttribute('data-state', 'open');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(portal.style.visibility).toBe('');
    expect(portal.style.pointerEvents).toBe('');
  });
});
