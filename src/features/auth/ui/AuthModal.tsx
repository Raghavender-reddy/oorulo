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
      className="fixed inset-0 z-[120] overflow-y-auto bg-bg md:flex md:items-center md:justify-center md:bg-ink/55 md:p-6"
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
