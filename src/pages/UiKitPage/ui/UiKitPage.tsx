import {
  ArrowLeft,
  Bell,
  Home,
  LayoutGrid,
  MapPin,
  Package,
  Search,
  ShoppingBag,
  Store,
  User,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Banner,
  BottomNav,
  Button,
  Card,
  Chip,
  Header,
  Line,
  Sheet,
  StateScreen,
  Stepper,
  Tag,
  TextField,
  Toggle,
  type BottomNavItem,
  type TagTone,
} from '@/shared/ui/manaOoriKit';

function Section({
  title,
  description,
  children,
}: {
  readonly title: string;
  readonly description: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-[20px] border border-line bg-white p-4 shadow-xs">
      <div>
        <h2 className="text-base font-extrabold text-ink">{title}</h2>
        <p className="mt-0.5 text-xs font-medium text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}

const TAG_TONES: ReadonlyArray<{ readonly tone: TagTone; readonly label: string }> = [
  { tone: 'teal', label: 'Open now' },
  { tone: 'gold', label: 'Gold pick' },
  { tone: 'food', label: 'Food' },
  { tone: 'warn', label: 'Low stock' },
  { tone: 'error', label: 'Out of stock' },
  { tone: 'muted', label: 'Closed' },
];

export function UiKitPage() {
  const navigate = useNavigate();
  const [navIndex, setNavIndex] = useState(0);
  const [iconNavIndex, setIconNavIndex] = useState(0);
  const [chip, setChip] = useState('Vegetables');
  const [quantity, setQuantity] = useState(2);
  const [saved, setSaved] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [name, setName] = useState('Mana Oori');
  const [email, setEmail] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);

  const emailError =
    emailTouched && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? 'Enter a valid email address.'
      : null;

  const pillItems: BottomNavItem[] = [
    { key: 'home', label: 'Home', active: navIndex === 0, onClick: () => setNavIndex(0) },
    { key: 'search', label: 'Search', active: navIndex === 1, onClick: () => setNavIndex(1) },
    { key: 'cart', label: 'Cart · 4', active: navIndex === 2, onClick: () => setNavIndex(2) },
    { key: 'account', label: 'Account', active: navIndex === 3, onClick: () => setNavIndex(3) },
  ];

  const iconItems: BottomNavItem[] = [
    {
      key: 'home',
      label: 'Home',
      icon: <Home className="h-4 w-4" aria-hidden="true" />,
      active: iconNavIndex === 0,
      onClick: () => setIconNavIndex(0),
    },
    {
      key: 'orders',
      label: 'Orders',
      icon: <Package className="h-4 w-4" aria-hidden="true" />,
      active: iconNavIndex === 1,
      onClick: () => setIconNavIndex(1),
    },
    {
      key: 'cart',
      label: 'Cart',
      icon: <ShoppingBag className="h-4 w-4" aria-hidden="true" />,
      active: iconNavIndex === 2,
      badge: 4,
      onClick: () => setIconNavIndex(2),
    },
    {
      key: 'profile',
      label: 'Account',
      icon: <User className="h-4 w-4" aria-hidden="true" />,
      active: iconNavIndex === 3,
      onClick: () => setIconNavIndex(3),
    },
  ];

  return (
    <div className="space-y-5 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-line bg-white p-5 shadow-xs">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-3 py-1 text-[11px] font-extrabold text-brand">
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            Mana Oori shared UI
          </span>
          <h1 className="mt-2 text-2xl leading-tight font-extrabold text-ink">
            Mana Oori Component Kit
          </h1>
          <p className="mt-1 text-xs font-medium text-muted">
            Live interactive components and states used across every customer, partner, and staff
            screen.
          </p>
        </div>
        <Button variant="primary" onClick={() => navigate('/')}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to App
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section
          title="Header"
          description="Customer storefront, admin, staff, and screen headers with back action."
        >
          <Header
            kind="customer"
            title="Mana Oori"
            subtitle={
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                Home, Makthal
              </span>
            }
            rightAction={
              <span className="shrink-0 rounded-full bg-gold px-3 py-2 text-xs font-extrabold text-ink">
                7am–7pm
              </span>
            }
          >
            <button
              type="button"
              className="mt-3 flex h-12 w-full items-center gap-2 rounded-[14px] bg-white px-4 text-left text-sm font-medium text-muted"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              Search “rice”, “milk”, “biryani”
            </button>
          </Header>

          <Header
            kind="admin"
            title="Mana Oori Admin Workspace"
            subtitle="Town operations & catalog"
            rightAction={
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10">
                <Bell className="h-4 w-4" aria-hidden="true" />
              </span>
            }
          />

          <Header
            kind="staff"
            title="Mana Oori Partner Store"
            subtitle="Seller dashboard"
            statusBadge="PARTNER"
          />

          <Header
            kind="screen"
            title="Cart"
            subtitle="3 items from Mana Oori Hub"
            onBack={() => navigate(-1)}
            rightAction={
              <span className="rounded-full bg-tint px-2.5 py-1 text-[11px] font-extrabold text-brand">
                3 items
              </span>
            }
          />
        </Section>

        <Section
          title="Bottom navigation"
          description="Pill-style customer bar plus icon layout. Tap an item to change the active state."
        >
          <div className="overflow-hidden rounded-[16px] border border-line">
            <BottomNav items={pillItems} ariaLabel="Customer bottom navigation" />
          </div>
          <div className="overflow-hidden rounded-[16px] border border-line">
            <BottomNav
              items={iconItems}
              ariaLabel="Icon bottom navigation"
              layout="icons"
            />
          </div>
        </Section>

        <Section
          title="Buttons"
          description="Main, secondary, disabled, gold, and danger variants. All are 52px tall with 16px radius."
        >
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">Continue</Button>
            <Button variant="secondary">Keep shopping</Button>
            <Button variant="primary" disabled>
              Disabled
            </Button>
            <Button variant="gold">Checkout</Button>
            <Button variant="danger">Remove</Button>
            <Button variant="text">View details</Button>
          </div>
          <Button variant="primary" fullWidth>
            Full-width main action
          </Button>
          <Button variant="secondary" fullWidth>
            Full-width secondary action
          </Button>
        </Section>

        <Section
          title="Text field"
          description="Normal, hint, focused, and error states. Typing an invalid email shows the error state."
        >
          <TextField
            id="kit-name"
            label="Full name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            hint="Shown on your orders and profile."
          />
          <TextField
            id="kit-email"
            label="Email address"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            onBlur={() => setEmailTouched(true)}
            error={emailError}
            placeholder="you@example.com"
          />
          <TextField
            id="kit-error"
            label="Phone number"
            defaultValue="123"
            error="Enter a valid 10-digit mobile number."
          />
          <TextField
            id="kit-disabled"
            label="Delivery town"
            value="Makthal"
            disabled
            readOnly
          />
        </Section>

        <Section
          title="Chips"
          description="Single-select filter chips with selected, unselected, and disabled states."
        >
          <div className="flex flex-wrap gap-2">
            {['Vegetables', 'Dairy', 'Snacks', 'Bakery', 'Beverages'].map((label) => (
              <Chip
                key={label}
                label={label}
                selected={chip === label}
                onClick={() => setChip(label)}
              />
            ))}
            <Chip label="Pharmacy" disabled />
          </div>
          <p className="text-xs font-bold text-muted">Selected: {chip}</p>
        </Section>

        <Section
          title="Status tags"
          description="Pill tags for teal, gold, food, warning, error, and muted statuses."
        >
          <div className="flex flex-wrap gap-2">
            {TAG_TONES.map((item) => (
              <Tag key={item.tone} tone={item.tone}>
                {item.label}
              </Tag>
            ))}
          </div>
        </Section>

        <Section
          title="Stepper"
          description="Quantity stepper in small and medium sizes. Tap minus or plus to change."
        >
          <div className="flex flex-wrap items-center gap-4">
            <Stepper
              value={quantity}
              onDecrement={() => setQuantity((value) => Math.max(0, value - 1))}
              onIncrement={() => setQuantity((value) => Math.min(9, value + 1))}
              disableDecrement={quantity === 0}
              disableIncrement={quantity === 9}
            />
            <Stepper
              size="sm"
              value={1}
              onDecrement={() => undefined}
              onIncrement={() => undefined}
              decreaseLabel="Decrease sample quantity"
              increaseLabel="Increase sample quantity"
            />
            <Stepper
              size="sm"
              value={9}
              onDecrement={() => undefined}
              onIncrement={() => undefined}
              disableIncrement
              decreaseLabel="Decrease max quantity"
              increaseLabel="Increase max quantity"
            />
          </div>
          <p className="text-xs font-bold text-muted">Quantity in cart: {quantity}</p>
        </Section>

        <Section
          title="Toggle"
          description="Switch rows with role=switch, checked and unchecked states plus a disabled state."
        >
          <div className="divide-y divide-line rounded-[16px] border border-line px-3">
            <Toggle label="Send order updates on WhatsApp" checked={saved} onChange={setSaved} />
            <Toggle label="Cash on delivery" checked={!saved} onChange={(next) => setSaved(!next)} />
            <Toggle label="Store pickup" checked={false} onChange={() => undefined} disabled />
          </div>
          <p className="text-xs font-bold text-muted">
            WhatsApp updates: {saved ? 'On' : 'Off'}
          </p>
        </Section>

        <Section
          title="Card"
          description="20px radius bordered card with dividers and summary rows."
        >
          <Card>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-tint text-brand">
                <Store className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-sm font-extrabold text-ink">Mana Oori Mart</h3>
                  <Tag tone="teal">Open</Tag>
                </div>
                <p className="mt-0.5 text-xs font-medium text-muted">
                  Groceries · Delivery in 20 mins
                </p>
              </div>
            </div>
            <div className="my-3 h-px bg-line" />
            <Line label="Item total" value="₹250" />
            <Line label="Delivery fee" value="₹20" />
            <Line label="To pay" value="₹270" strong />
          </Card>
        </Section>

        <Section
          title="Banners"
          description="Info, warning, and error banners. Error banners expose role=alert."
        >
          <Banner tone="info">
            Fresh vegetables arrive every morning at 6am.
          </Banner>
          <Banner tone="warning">
            Only 2 packs of milk are left in stock today.
          </Banner>
          <Banner tone="error">
            This item is unavailable for delivery to your address.
          </Banner>
        </Section>

        <Section
          title="Bottom sheet"
          description="28px top radius sheet with title, close button, body content, and actions."
        >
          <Button variant="secondary" fullWidth onClick={() => setSheetOpen(true)}>
            Open bottom sheet
          </Button>
          <Sheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
            title="Add delivery instructions"
          >
            <TextField
              id="kit-sheet-note"
              label="Instructions for the rider"
              placeholder="Gate code, landmark, or floor"
            />
            <div className="mt-3 flex flex-col gap-2">
              <Button variant="primary" fullWidth onClick={() => setSheetOpen(false)}>
                Save instructions
              </Button>
              <Button variant="secondary" fullWidth onClick={() => setSheetOpen(false)}>
                Cancel
              </Button>
            </div>
          </Sheet>
        </Section>

        <Section
          title="State screen"
          description="Empty and status states with optional primary action."
        >
          <StateScreen
            badge={<ShoppingBag className="h-7 w-7" aria-hidden="true" />}
            title="Your cart is empty"
            message="Add fresh groceries or restaurant food from your town store to get started."
            primaryAction={
              <Button variant="primary" fullWidth onClick={() => navigate('/')}>
                Start shopping
              </Button>
            }
          />
        </Section>
      </div>
    </div>
  );
}
