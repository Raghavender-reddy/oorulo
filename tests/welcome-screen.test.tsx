import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WelcomePage, WELCOME_SEEN_KEY } from '@/pages/WelcomePage';

const authState = vi.hoisted(() => ({
  user: null as { id: string; email?: string } | null,
  isLoading: false,
}));

vi.mock('@/features/auth', () => ({
  useAuth: () => authState,
}));

function renderSplash() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/location" element={<p>Sign in screen</p>} />
        <Route path="/home" element={<p>Home screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState.user = null;
  authState.isLoading = false;
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('R_Splash — WelcomePage', () => {
  it('renders the exact splash copy, logo, loading spinner and sign-in link', () => {
    renderSplash();

    const link = screen.getByRole('link', { name: 'Open Mana Oori' });
    expect(link).toHaveAttribute('href', '/location');
    expect(screen.getByText('Mana Oori')).toBeInTheDocument();
    expect(screen.getByText('Grocery and food, delivered home')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByText('Tap to continue')).not.toBeInTheDocument();
    expect(screen.queryByText('Within 5 km')).not.toBeInTheDocument();
  });

  it('remembers the visit and opens sign-in when tapped', () => {
    renderSplash();

    fireEvent.click(screen.getByRole('link', { name: 'Open Mana Oori' }));

    expect(sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe('1');
    expect(screen.getByText('Sign in screen')).toBeInTheDocument();
  });

  it('opens the store for an already signed-in user', () => {
    authState.user = { id: 'u-1', email: 'name@example.com' };
    renderSplash();

    const link = screen.getByRole('link', { name: 'Open Mana Oori' });
    expect(link).toHaveAttribute('href', '/home');

    fireEvent.click(link);
    expect(sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe('1');
    expect(screen.getByText('Home screen')).toBeInTheDocument();
  });

  it('advances automatically after the loading hold', () => {
    vi.useFakeTimers();
    renderSplash();

    act(() => {
      vi.advanceTimersByTime(1600);
    });

    expect(sessionStorage.getItem(WELCOME_SEEN_KEY)).toBe('1');
    expect(screen.getByText('Sign in screen')).toBeInTheDocument();
  });

  it('keeps showing the splash spinner while auth is still loading', () => {
    vi.useFakeTimers();
    authState.isLoading = true;
    renderSplash();

    expect(screen.getByRole('img', { name: 'Loading' })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText('Mana Oori')).toBeInTheDocument();
    expect(screen.queryByText('Sign in screen')).not.toBeInTheDocument();
  });
});
