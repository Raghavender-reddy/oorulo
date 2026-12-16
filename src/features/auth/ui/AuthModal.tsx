import { SignInScreen } from './SignInScreen';
import { useAuth } from '../model/AuthProvider';

export function AuthModal() {
  const { isAuthModalOpen, authModalDefaultMode, closeAuthModal } = useAuth();

  if (!isAuthModalOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to Mana Oori"
      className="fixed inset-0 z-50 overflow-y-auto bg-bg"
    >
      <SignInScreen
        variant="modal"
        onClose={closeAuthModal}
        onContinue={closeAuthModal}
        initialStaffMode={authModalDefaultMode === 'signup' ? 'signup' : null}
      />
    </div>
  );
}
