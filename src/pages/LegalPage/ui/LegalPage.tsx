import { ShieldCheck } from 'lucide-react';

export function LegalPage() {
  return (
    <div className="space-y-4 pb-8 md:mx-auto md:max-w-3xl">
      <div className="rounded-3xl border border-line bg-white p-5 shadow-2xs space-y-4 md:p-8">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-brand" />
          <h1 className="text-lg font-extrabold text-ink">Mana Oori Terms &amp; Privacy</h1>
        </div>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">1. Platform Terms</h2>
          <p>
            Mana Oori operates as your local single-seller quick-commerce storefront for groceries,
            fresh produce, partner kitchen food, pharmacy essentials, and home services within
            configured town serviceability radii.
          </p>
          <p>
            All product prices, taxes, coupon discounts, and stock availability are validated
            server-side at checkout. UPI deep links (`upi://pay`) initiate payment in your UPI app;
            payment confirmation is recorded only upon verified settlement or Cash on Delivery
            collection.
          </p>
        </section>

        <section className="space-y-1.5 text-xs leading-relaxed text-muted">
          <h2 className="text-sm font-bold text-ink">2. Privacy &amp; Location Data</h2>
          <p>
            Your delivery addresses, phone number, and GPS coordinates are protected by PostgreSQL
            Row-Level Security (RLS) and are used strictly for serviceability checks, order
            fulfillment, and delivery routing.
          </p>
        </section>
      </div>
    </div>
  );
}
