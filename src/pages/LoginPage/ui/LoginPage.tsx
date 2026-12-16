import { useNavigate } from 'react-router-dom';
import { SignInScreen } from '@/features/auth/ui/SignInScreen';
import { WELCOME_SEEN_KEY } from '@/pages/WelcomePage/ui/WelcomePage';

/**
 * R_SignIn — Mana Oori Google sign-in page.
 */
export function LoginPage() {
  const navigate = useNavigate();

  const continueToLocation = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/location', { replace: true });
  };

  return <SignInScreen variant="page" onContinue={continueToLocation} />;
}
