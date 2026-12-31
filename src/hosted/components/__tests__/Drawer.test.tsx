import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { Drawer } from '../Drawer';

// TD-009: the portal's drawer had the app drawer's unnamed role="dialog"
describe('hosted Drawer', () => {
  it('is a dialog named by its title', () => {
    render(
      <Drawer title="New expense" onClose={vi.fn()} closeLabel="Close">
        body
      </Drawer>,
    );

    expect(screen.getByRole('dialog', { name: 'New expense' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  // AC1 (MUT-91): the portal reuses the shared spring drawer (MUT-80, R2), not a copy.
  it('is the shared DrawerFrame: its classes, and its close button presses (L10)', () => {
    render(
      <Drawer title="New expense" onClose={vi.fn()} closeLabel="Close">
        body
      </Drawer>,
    );
    const dialog = screen.getByRole('dialog', { name: 'New expense' });
    expect(dialog).toHaveClass('drawer');
    expect(dialog.querySelector('.drawer-body')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('drawer-close', 'press');
  });

  it('no portal source but this wrapper builds a dialog of its own', () => {
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
        return /\.tsx?$/.test(name) ? [path] : [];
      });
    // MUT-583 F2: the partner QR is a full-screen view that grows from its button, not a drawer.
    // MUT-1389: the profile chip's sheet is a popover under the chip (a bottom sheet on a phone), not a drawer.
    // MUT-628: the save confirmation is a full-screen modal over the drawer, not a drawer.
    // MUT-1615: the letterhead preview opens full screen on a phone, a view of the page, not a drawer.
    // MUT-1868: the rate override is a popover under its button on the issue drawer, not a drawer.
    // MUT-2084: the notification bell's list is a popover under the bell (a sheet on a phone), like the profile chip's, not a drawer.
    // MUT-2540: All places is the narrow screen's menu of pages, a sheet of the frame like the profile chip's, not a drawer.
    // MUT-2546: the search drops from the top bar over the page (a sheet on a phone), a part of the frame, not a drawer.
    // MUT-1728: ClientBookBand only asks whether a dialog is open (document.querySelector('[role="dialog"]')); reading one is not building one.
    // MUT-2591: AskDocumentsDrawer finds the drawer it sits in (`closest('[role="dialog"]')`) to keep the keyboard there.
    // MUT-2819: a receipt's picture opens full screen over the comparison, a view of the picture, not a drawer; focus stays in it as in a drawer.
    const QUERY_READS = /(?:querySelector(?:All)?|closest(?:<\w+>)?)\(\s*(?:'[^']*'|"[^"]*"|`[^`]*`)\s*\)/g;
    const own = files('src/hosted').filter((path) => !path.endsWith('PartnerQrOverlay.tsx') && !path.endsWith('SaveMoment.tsx') && !path.endsWith('ProfileSheet.tsx') && !path.endsWith('NotificationBell.tsx') && !path.endsWith('PortalNav.tsx') && !path.endsWith('PortalSearch.tsx') && !path.endsWith('LetterheadPreview.tsx') && !path.endsWith('ComparePictures.tsx') && !path.endsWith('RateOverridePopover.tsx') && /role=["']dialog["']|aria-modal/.test(readFileSync(path, 'utf8').replace(QUERY_READS, '')));
    expect(own).toEqual([]);
    expect(readFileSync('src/hosted/components/Drawer.tsx', 'utf8')).toMatch(/from '\.\.\/\.\.\/components\/ui\/drawer\/DrawerFrame'/);
  });
});
