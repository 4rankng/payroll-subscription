import { useEffect } from 'react';

/**
 * Release Radix overlay resources that outlive their dialogs.
 *
 * A Radix Dialog/Sheet keeps the page non-interactive while open: it sets
 * `pointer-events: none` (DismissableLayer), an overflow/scroll-bar lock
 * (`data-scroll-locked`, react-remove-scroll) on <body>, and renders a fixed
 * `inset-0 z-50` overlay that intercepts every click. All of that is supposed
 * to be torn down the moment no dialog is open. Teardown can be interrupted —
 * a missed exit `animationend` (WebKit throttling), an unmount racing a close,
 * nested layers closing out of order — and then the page stays frozen after
 * the drawer is visually gone: nothing is clickable anywhere.
 *
 * This sentinel enforces Radix's own contract at one owning point instead of
 * patching individual drawers: when no `data-state="open"` dialog exists,
 * (1) any body scroll/pointer lock left behind is released, and
 * (2) portals whose dialogs have all finished closing are hidden so a stuck
 *     invisible overlay cannot keep eating clicks.
 *
 * It only acts on states Radix guarantees to be transient; while any dialog is
 * open it does nothing (and clears markers it may have set on a re-opened
 * portal). A MutationObserver catches the transitions, an interval re-checks
 * so a state that "settles stuck" without further mutations is still healed.
 */

const TICK_MS = 400;
const HIDE_AFTER_MS = 1000;

const OPEN_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

const LOCKED_BODY_PROPS = ['pointerEvents', 'overflow', 'overflowX', 'overflowY'] as const;

interface SentinelState {
  stuckSince: WeakMap<HTMLElement, number>;
  timer: number;
}

function releaseBodyLock() {
  const body = document.body;
  if (body.hasAttribute('data-scroll-locked')) {
    body.removeAttribute('data-scroll-locked');
  }
  for (const prop of LOCKED_BODY_PROPS) {
    const value = body.style[prop];
    if (value === 'none' || value === 'hidden') {
      body.style[prop] = '';
    }
  }
}

function hideStuckPortals(state: SentinelState, now: number) {
  const portals = document.querySelectorAll<HTMLElement>('[data-radix-portal]');
  portals.forEach((portal) => {
    const hasOpen = portal.querySelector(OPEN_DIALOG_SELECTOR) !== null;
    if (hasOpen) {
      // A portal we hid may have been re-rendered open by Radix; unhide.
      if (portal.style.visibility === 'hidden') {
        portal.style.visibility = '';
        portal.style.pointerEvents = '';
      }
      state.stuckSince.delete(portal);
      return;
    }
    const firstStuck = state.stuckSince.get(portal) ?? now;
    state.stuckSince.set(portal, firstStuck);
    if (now - firstStuck >= HIDE_AFTER_MS) {
      portal.style.pointerEvents = 'none';
      portal.style.visibility = 'hidden';
    }
  });
}

function sweep(state: SentinelState) {
  const anyOpen = document.querySelector(OPEN_DIALOG_SELECTOR) !== null;
  if (anyOpen) {
    document.querySelectorAll<HTMLElement>('[data-radix-portal]').forEach((portal) => {
      if (portal.style.visibility === 'hidden') {
        portal.style.visibility = '';
        portal.style.pointerEvents = '';
      }
    });
    state.stuckSince = new WeakMap();
    return;
  }
  releaseBodyLock();
  hideStuckPortals(state, Date.now());
}

export function useRadixOverlaySentinel() {
  useEffect(() => {
    const state: SentinelState = { stuckSince: new WeakMap(), timer: 0 };

    const observer = new MutationObserver(() => sweep(state));
    observer.observe(document.body, { attributes: true, attributeFilter: ['style', 'data-scroll-locked'] });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    state.timer = window.setInterval(() => sweep(state), TICK_MS);
    // Heal anything already stuck when the sentinel mounts (e.g. after HMR).
    sweep(state);

    return () => {
      observer.disconnect();
      window.clearInterval(state.timer);
    };
  }, []);
}
