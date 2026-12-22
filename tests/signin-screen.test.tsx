import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthModal } from '@/features/auth/ui/AuthModal';
import { LoginPage } from '@/pages/LoginPage';
import { WELCOME_SEEN_KEY } from '@/pages/WelcomePage';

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

function renderLogin(entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/location" element={<p>Location step</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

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
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('R_SignIn — Mana Oori Google sign-in', () => {
  it('renders the prototype layout, copy and support pills', () => {
    renderLogin();

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Your town’s groceries,');
    expect(heading).toHaveTextContent('at your door.');
    expect(heading.parentElement).toHaveClass(
      'h-[450px]',
      'rounded-b-[48px]',
      'bg-brand',
    );
    expect(screen.getByText('₹20 delivery')).toBeInTheDocument();
    expect(screen.getByText('Cash / UPI')).toBeInTheDocument();
    expect(screen.getByText('7am–7pm')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in or create account' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Sign in with your phone number or email. We use it only for orders.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Just browse/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Staff or admin? Sign in here' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Telugu/i)).not.toBeInTheDocument();
    expectEnglishOnly();
  });

  it('starts real Google OAuth once and shows the signing-in sheet while pending', async () => {
    let resolveSignIn: (value: string | null) => void = () => undefined;
    authState.signInWithGoogle.mockImplementation(
      () =>
        new Promise<string | null>((resolve) => {
          resolveSignIn = resolve;
        }),
    );
    renderLogin('/login?staff=1');

    const googleButton = screen.getByRole('button', {
      name: 'Continue with Google',
    });
    fireEvent.click(googleButton);
    fireEvent.click(googleButton);

    expect(authState.signInWithGoogle).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('dialog', { name: 'Signing you in' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Loading' })).toHaveClass(
      'animate-spin',
      'border-[#D5EAE8]',
      'border-t-[#006D6F]',
    );
    expect(
      screen.queryByRole('dialog', { name: 'Choose an account' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument();

    await act(async () => {
      resolveSignIn(null);
    });
  });

  it('moves to R_SignInFail instead of a success state when Google sign-in fails', async () => {
    authState.signInWithGoogle.mockResolvedValue('Google did not respond.');
    renderLogin('/login?staff=1');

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
    expect(
      screen.queryByRole('dialog', { name: 'Signing you in' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Signed in')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Continue with Google' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      screen.getByRole('button', { name: 'Continue with Google' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Could not sign you in')).not.toBeInTheDocument();
  });

  it('shows the cancelled notice for an access-denied OAuth redirect', async () => {
    window.history.replaceState(
      {},
      '',
      '/login?error=access_denied&error_code=access_denied',
    );
    renderLogin();

    expect(screen.getByRole('status')).toHaveTextContent(
      'Sign-in cancelled. Please sign in to order.',
    );
    await waitFor(() => {
      expect(window.location.search).toBe('');
    });
  });

  it('shows the signed-in sheet and continues to the location gate', () => {
    authState.user = { id: 'user-1', email: 'name@example.com' };
    renderLogin();

    expect(
      screen.getByRole('dialog', { name: 'Signed in' }),
    ).toBeInTheDocument();
    expect(screen.getByText('✓')).toBeInTheDocument();
    expectEnglishOnly();

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    expect(screen.getByText('Location step')).toBeInTheDocument();
    expect(sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe('1');
  });

  it('keeps staff email sign-in available behind the staff link', async () => {
    renderLogin('/login?staff=1');

    fireEvent.click(
      screen.getByRole('button', { name: 'Staff or admin? Sign in here' }),
    );

    expect(
      screen.getByRole('dialog', { name: 'Staff or admin sign in' }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Email address'), {
      target: { value: 'staff@example.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Password'), {
      target: { value: 'secret123' },
    });
    const form = screen.getByPlaceholderText('Email address').closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);

    await waitFor(() => {
      expect(authState.signInWithPassword).toHaveBeenCalledWith(
        'staff@example.com',
        'secret123',
      );
    });
  });

  it('renders the same sign-in screen inside AuthModal and opens staff signup for seller signup', () => {
    authState.isAuthModalOpen = true;
    const { unmount } = render(<AuthModal />);

    expect(
      screen.getByRole('dialog', { name: 'Sign in to Mana Oori' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign in or create account' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close sign in' }));
    expect(authState.closeAuthModal).toHaveBeenCalledTimes(1);
    unmount();

    authState.isAuthModalOpen = true;
    authState.authModalDefaultMode = 'signup';
    render(<AuthModal />);

    expect(
      screen.getByRole('dialog', { name: 'Staff or admin sign in' }),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: 'Create account' }).length,
    ).toBeGreaterThan(0);
  });
});
