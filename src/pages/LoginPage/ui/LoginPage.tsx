import { useNavigate, useSearchParams } from 'react-router-dom';
import { SignInScreen } from '@/features/auth/ui/SignInScreen';
import { WELCOME_SEEN_KEY } from '@/pages/WelcomePage/ui/WelcomePage';

/**
 * R_SignIn — Mana Oori Google sign-in page.
 * Customers can sign in with Google or just browse. Staff (riders, restaurants, admins) use
 * /login?staff=1, so the staff option is not shown to customers.
 */
export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const isStaffLink = params.get('staff') === '1';

  const continueToLocation = () => {
    try {
      sessionStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // ignore storage errors
    }
    navigate('/location', { replace: true });
  };

  return (
    <SignInScreen
      variant="page"
      onContinue={continueToLocation}
      onBrowse={continueToLocation}
      showStaffLink={isStaffLink}
      showGoogle={isStaffLink}
      autoBrowseSeconds={isStaffLink ? 0 : 5}
    />
  );
}
