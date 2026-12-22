import { X } from 'lucide-react';
import { CustomerAuthForm } from './CustomerAuthForm';

interface CustomerSignInSheetProps {
  readonly initialMode?: 'signin' | 'signup';
  readonly onClose: () => void;
}

/** Bottom sheet wrapper around the phone or email sign in form. */
export function CustomerSignInSheet({ initialMode = 'signin', onClose }: CustomerSignInSheetProps) {
  return (
    <div className="absolute inset-0 z-20 flex flex-col justify-end bg-[rgba(10,25,17,0.55)] md:fixed md:items-center md:justify-center md:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in or create account"
        className="flex max-h-[92dvh] flex-col gap-3 overflow-y-auto rounded-t-[28px] bg-white px-4 py-5 md:w-full md:max-w-md md:rounded-[28px] md:p-6 md:shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <b className="text-[17px] leading-[normal] font-bold">Sign in or create account</b>
            <p className="mt-0.5 text-[12px] text-muted">
              Use your phone number or email. Sign in the same way each time to see your orders.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-tint text-brand"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <CustomerAuthForm initialMode={initialMode} />
      </div>
    </div>
  );
}
