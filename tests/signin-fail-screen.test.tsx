import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInFailScreen } from '@/features/auth/ui/SignInFailScreen';
import { SignInScreen } from '@/features/auth/ui/SignInScreen';

const authState = vi.hoisted(() => ({
  user: null as { id: string; email?: string } | null,
  isAuthModalOpen: false,
  authModalDefaultMode: 'signin' as 'signin' | 'signup',
  signInWithGoogle: vi.fn<() => Promise<string | null>>(),
  signInWithPassword: vi.fn<(email: string, password: string) => Promise<string | null>>(),
  signUpWithPassword: vi.fn<
    (params: {
      email: string;
      password: string;
      fullName: string;
      phone: string;
      accountType: 'BUYER' | 'SELLER';
    }) => Promise<{ error: string | null; needsConfirmation: boolean }>
  >(),
  closeAuthModal: vi.fn<() => void>(),
}));

vi.mock('@/features/auth/model/AuthProvider', () => ({
  useAuth: () => authState,
}));

function expectEnglishOnly() {
  const text = document.body.textContent ?? '';
  expect(text).not.toMatch(/[\u0C00-\u0C7F]/);
  expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
  expect(text).not.toMatch(/oorulo/i);
}

beforeEach(() => {
  authState.user = null;
  authState.isAuthModalOpen = false;
  authState.authModalDefaultMode = 'signin';
  authState.signInWithGoogle.mockReset().mockResolvedValue(null);
  authState.signInWithPassword.mockReset().mockResolvedValue(null);
  authState.signUpWithPassword
    .mockReset()
    .mockResolvedValue({ error: null, needsConfirmation: false });
  authState.closeAuthModal.mockReset();
  window.history.replaceState({}, '', '/login');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R_SignInFail — Mana Oori sign-in failed screen', () => {
  it('renders the exact failure layout, copy and retry action', () => {
    const onTryAgain = vi.fn();
    render(<SignInFailScreen onTryAgain={onTryAgain} />);

    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Could not sign you in',
    });
    expect(heading).toHaveClass('text-[22px]', 'leading-7', 'font-extrabold');
    expect(
      screen.getByText('Google did not respond. Your details are safe.'),
    ).toHaveClass('text-sm', 'leading-5', 'text-muted');
    expect(heading.parentElement).toHaveClass(
      'flex-1',
      'flex-col',
      'items-center',
      'justify-center',
      'gap-3.5',
      'p-7',
      'text-center',
    );

    const mark = screen.getByText('!');
    expect(mark).toHaveClass(
      'h-[104px]',
      'w-[104px]',
      'rounded-full',
      'bg-error',
      'text-[48px]',
      'font-extrabold',
      'text-white',
    );
    expect(mark).toHaveAttribute('aria-hidden', 'true');

    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry.parentElement).toHaveClass(
      'flex-none',
      'gap-2',
      'border-t',
      'border-line',
      'bg-white',
      'px-4',
      'pt-2.5',
      'pb-3.5',
    );
    expect(retry).toHaveClass(
      'h-[52px]',
      'rounded-2xl',
      'border-2',
      'border-brand',
      'bg-brand',
      'text-[15px]',
      'font-extrabold',
      'text-white',
    );
    expect(
      screen.queryByRole('button', { name: 'Close sign in' }),
    ).not.toBeInTheDocument();

    fireEvent.click(retry);
    expect(onTryAgain).toHaveBeenCalledTimes(1);
    expectEnglishOnly();
  });

  it('opens from a thrown Google sign-in error and Try again returns to R_SignIn', async () => {
    authState.signInWithGoogle.mockRejectedValue(new Error('network down'));
    render(<SignInScreen showGoogle />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    );

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Could not sign you in',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(
      screen.getByRole('button', { name: 'Continue with Google' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1 }),
    ).toHaveTextContent('Your town’s groceries,');
  });

  it('opens from an OAuth error redirect and clears the error query', async () => {
    window.history.replaceState(
      {},
      '',
      '/login?error=server_error&error_description=provider+unavailable',
    );
    render(<SignInScreen showGoogle />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Could not sign you in' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
  });

  it('shows the failure screen inside AuthModal with a close control', async () => {
    authState.isAuthModalOpen = true;
    authState.signInWithGoogle.mockResolvedValue('Google did not respond.');
    render(
      <SignInScreen variant="modal" showGoogle onClose={authState.closeAuthModal} />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue with Google' }),
    );
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Could not sign you in',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Google did not respond. Your details are safe.'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close sign in' }));
    expect(authState.closeAuthModal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      screen.getByRole('button', { name: 'Continue with Google' }),
    ).toBeInTheDocument();
  });
});
