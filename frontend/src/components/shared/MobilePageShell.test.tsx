import { render } from '@testing-library/react';
import { MobilePageShell } from './MobilePageShell';

describe('MobilePageShell bottom-nav clearance (PAYSUB-57)', () => {
  it('reserves bottom padding for the fixed nav plus safe-area inset', () => {
    const { container } = render(
      <MobilePageShell>
        <p>Nội dung</p>
      </MobilePageShell>,
    );

    const shell = container.firstElementChild as HTMLElement;
    // The var fallback must be valid CSS with spaces around the operator —
    // the previous calc(5rem+env(...)) fallback was invalid, so pages outside
    // the .mobile-page scope got padding-bottom: 0 and slid under the nav.
    expect(shell.className).toContain(
      'pb-[var(--mobile-page-bottom-padding,calc(4.25rem_+_env(safe-area-inset-bottom)))]',
    );
  });
});
