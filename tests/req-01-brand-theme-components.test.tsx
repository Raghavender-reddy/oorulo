import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitPage } from '@/pages/UiKitPage/ui/UiKitPage';
import { Banner, Button, TextField, Toggle } from '@/shared/ui/manaOoriKit';

const projectRoot = path.resolve(__dirname, '..');

// Files that draw the "Oorulo" wordmark (the logo text).
const WORDMARK_FILES = [
  path.join('WelcomePage', 'ui', 'WelcomePage.tsx'),
  path.join('shared', 'ui', 'OoruloWordmark.tsx'),
];

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

function collectSourceFiles(dir: string, extensions: ReadonlyArray<string>): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      files.push(full);
    }
  }
  return files;
}

function renderKit() {
  return render(
    <MemoryRouter initialEntries={['/ui-kit']}>
      <UiKitPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
});

describe('REQ-01 — brand, theme and shared components', () => {
  it('defines the Mana Oori Teal and Gold tokens and Plus Jakarta Sans with no legacy tokens', () => {
    const css = readProjectFile('src/index.css');
    const expectedTokens: ReadonlyArray<[string, string]> = [
      ['--color-brand', '#4B1FA8'],
      ['--color-gold', '#F5C451'],
      ['--color-ink', '#1E1238'],
      ['--color-muted', '#6A6285'],
      ['--color-tint', '#F0E9FD'],
      ['--color-bg', '#F9F6FF'],
      ['--color-line', '#E7DEF8'],
      ['--color-cta', '#4B1FA8'],
      ['--color-error', '#B42318'],
      ['--color-error-bg', '#FDECEA'],
      ['--color-warn-ink', '#5C4A00'],
      ['--color-warn-bg', '#FFF6C2'],
      ['--color-disabled', '#E7ECE9'],
      ['--color-food', '#D4522A'],
      ['--color-food-bg', '#FDE4D9'],
    ];
    for (const [token, value] of expectedTokens) {
      expect(css).toMatch(new RegExp(`${token}:\\s*${value}`, 'i'));
    }
    expect(css).toMatch(/--font-sans:\s*"Plus Jakarta Sans"/);

    const html = readProjectFile('index.html');
    expect(html).toMatch(/Plus(?:\+| )Jakarta(?:\+| )Sans/);
    expect(html).toMatch(/<title>Oorulo/);
    expect(html).toMatch(/name="theme-color"\s+content="#F9F6FF"/i);

    const scanFiles = [
      ...collectSourceFiles(path.join(projectRoot, 'src'), ['.ts', '.tsx', '.css']),
      path.join(projectRoot, 'index.html'),
      path.join(projectRoot, 'vite.config.ts'),
      path.join(projectRoot, 'package.json'),
      path.join(projectRoot, 'public/favicon.svg'),
    ];
    const legacyColorPattern =
      /#(?:144d29|0f3d20|53b175|3f915d|429a63|181725|7c7c7c|f2f3f2|3f915d|059669|16a34a)\b|--oorulo-|--kit-|(?:bg|text|border|ring|fill|stroke)-(?:emerald|green)-\d{2,3}/i;

    for (const file of scanFiles) {
      const content = fs.readFileSync(file, 'utf8');
      const label = path.relative(projectRoot, file);
      expect(content, `${label} still contains a legacy token or colour`).not.toMatch(
        legacyColorPattern,
      );
      expect(content, `${label} contains Telugu script`).not.toMatch(/[\u0C00-\u0C7F]/);
      expect(content, `${label} contains an emoji`).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('ships Mana Oori branding only in user-visible source, metadata, and PWA manifest', () => {
    const sourceFiles = collectSourceFiles(path.join(projectRoot, 'src'), ['.ts', '.tsx', '.css']);
    const forbiddenBrandPattern =
      /OoruLo(?![A-Za-z])|TownMarket|mee oori|Your Ooru|local ooru|\booru\b|Bring OoruLo|Ooru Special|Traditional Ooru/i;

    // The splash wordmark is the one place the product name is styled as "Oorulo".
    const cleanedSources = sourceFiles
      .filter((file) => !WORDMARK_FILES.some((name) => file.endsWith(name)))
      .map((file) => {
      const content = fs
        .readFileSync(file, 'utf8')
        // Internal authorization symbols and persisted local-storage keys are
        // retained for existing data compatibility; they are never shown in UI.
        .replace(
          /OoruLoRoleCode|OoruLoPermission|ALL_OORULO_PERMISSIONS/g,
          '',
        )
        .replace(/oorulo[-_][a-z0-9_-]+/gi, '');
      return { file, content };
    });

    for (const { file, content } of cleanedSources) {
      expect(
        content,
        `${path.relative(projectRoot, file)} still references the old brand or wording`,
      ).not.toMatch(forbiddenBrandPattern);
    }

    const viteConfig = readProjectFile('vite.config.ts');
    expect(viteConfig).toMatch(/name:\s*'Oorulo/);
    expect(viteConfig).toMatch(/short_name:\s*'Oorulo'/);
    expect(viteConfig).toMatch(/theme_color:\s*'#F9F6FF'/);
    expect(viteConfig).not.toMatch(/OoruLo/);
  });

  it('renders every shared component in every state on the live UiKitPage', () => {
    renderKit();

    expect(screen.getByRole('heading', { name: 'Mana Oori Component Kit' })).toBeInTheDocument();

    // Header variants
    expect(screen.getByRole('heading', { name: 'Mana Oori' })).toBeInTheDocument();
    expect(screen.getByText('Home, Makthal')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Mana Oori Admin Workspace' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Mana Oori Partner Store' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cart' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument();

    // Bottom navigation states
    const customerNav = screen.getByRole('navigation', { name: 'Customer bottom navigation' });
    const searchTab = within(customerNav).getByRole('button', { name: 'Search' });
    expect(within(customerNav).getByRole('button', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    fireEvent.click(searchTab);
    expect(searchTab).toHaveAttribute('aria-current', 'page');
    expect(within(customerNav).getByText('Cart · 4')).toBeInTheDocument();
    expect(
      screen.getByRole('navigation', { name: 'Icon bottom navigation' }),
    ).toBeInTheDocument();

    // Button states
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Keep shopping' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Disabled' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Checkout' })).toBeEnabled();

    // Text fields with hint and error states
    expect(screen.getByLabelText('Full name')).toHaveValue('Mana Oori');
    expect(screen.getByText('Shown on your orders and profile.')).toBeInTheDocument();
    const email = screen.getByLabelText('Email address');
    expect(email).not.toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(email, { target: { value: 'not-an-email' } });
    fireEvent.blur(email);
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid 10-digit mobile number.')).toBeInTheDocument();

    // Chips
    const dairyChip = screen.getByRole('button', { name: 'Dairy' });
    expect(dairyChip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(dairyChip);
    expect(dairyChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Selected: Dairy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pharmacy' })).toBeDisabled();

    // Status tags
    for (const label of [
      'Open now',
      'Gold pick',
      'Food',
      'Low stock',
      'Out of stock',
      'Closed',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    // Stepper
    expect(screen.getByText('Quantity in cart: 2')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity' }));
    expect(screen.getByText('Quantity in cart: 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Decrease quantity' }));
    expect(screen.getByText('Quantity in cart: 2')).toBeInTheDocument();

    // Toggle
    const toggle = screen.getByRole('switch', { name: 'Send order updates on WhatsApp' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('switch', { name: 'Store pickup' })).toBeDisabled();

    // Card
    expect(screen.getByRole('heading', { name: 'Mana Oori Mart' })).toBeInTheDocument();
    expect(screen.getByText('To pay')).toBeInTheDocument();
    expect(screen.getByText('₹270')).toBeInTheDocument();

    // Banners
    expect(
      screen
        .getByText('Fresh vegetables arrive every morning at 6am.')
        .closest('[role="status"]'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Only 2 packs of milk are left in stock today.').closest('[role="status"]'),
    ).toBeInTheDocument();
    expect(
      screen
        .getByText('This item is unavailable for delivery to your address.')
        .closest('[role="alert"]'),
    ).toBeInTheDocument();

    // Bottom sheet
    expect(screen.queryByRole('dialog', { name: 'Add delivery instructions' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open bottom sheet' }));
    const sheet = screen.getByRole('dialog', { name: 'Add delivery instructions' });
    expect(within(sheet).getByLabelText('Instructions for the rider')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Add delivery instructions' })).toBeNull();
  });

  it('exposes canonical component APIs for disabled buttons, error fields, toggles, and banners', () => {
    render(
      <div>
        <Button disabled>Save changes</Button>
        <TextField id="req-01-field" label="Email" error="Email is required." />
        <Toggle label="Notifications" checked={false} onChange={() => undefined} />
        <Banner tone="info">Info message</Banner>
        <Banner tone="warning">Warning message</Banner>
        <Banner tone="error">Error message</Banner>
      </div>,
    );

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    const input = screen.getByLabelText('Email');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'req-01-field-error');
    expect(screen.getByText('Email is required.')).toHaveAttribute(
      'id',
      'req-01-field-error',
    );
    expect(screen.getByRole('switch', { name: 'Notifications' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    expect(screen.getByText('Error message').closest('[role="alert"]')).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(2);
  });
});
