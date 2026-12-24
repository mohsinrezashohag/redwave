/**
 * AdminHomePage — the role-gated Administration hub (design-system §10.6, SRS AUTH-014): one place that
 * links out to every org-wide config area. Cards are shown per the caller's permissions (convenience; the
 * server enforces each target). Built this session: Profile change reviews. The rest are "coming soon"
 * (user management, roles, notification settings arrive in Session 2; commission/clients/expenses live in
 * their own future screens). A user with no admin permission gets AccessDenied.
 */
import {
  Bell,
  CalendarRange,
  Columns3,
  Megaphone,
  Receipt,
  Route,
  ScrollText,
  ShieldCheck,
  ShoppingBag,
  Tags,
  ShoppingCart,
  SlidersHorizontal,
  UserCog,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { PageHeader } from '../../../components/ui';
import { BirthdaysCard } from '../../reps/components/BirthdaysCard';
import { ChatbotSettingsCard } from '../../chatbot/components/ChatbotSettingsCard';
import { SalesSettingsCard } from '../../sales/components/SalesSettingsCard';
import { useAuth } from '../../../auth/useAuth';
import { AccessDenied } from '../../dashboards/components/AccessDenied';
import { AdminHubCard } from '../components/AdminHubCard';
import styles from '../admin.module.css';

interface HubCard {
  title: string;
  description: string;
  icon: ReactNode;
  /** Permission that reveals the card (convenience gate). */
  permission: string;
  /** Route when built; omit for "coming soon". */
  to?: string;
}

const CARDS: HubCard[] = [
  {
    title: 'Profile change reviews',
    description: 'Approve or reject pending changes to reps’ and users’ profiles.',
    icon: <ShieldCheck size={20} />,
    permission: 'profile:approve',
    to: '/admin/profile-review',
  },
  { title: 'Users', description: 'Create users, assign roles, and deactivate access.', icon: <Users size={20} />, permission: 'users:view', to: '/admin/users' },
  { title: 'Roles & Permissions', description: 'Build roles from a module × action permission matrix.', icon: <UserCog size={20} />, permission: 'roles:view', to: '/admin/roles' },
  { title: 'Notification settings', description: 'Per-event channels and title/body templates.', icon: <Bell size={20} />, permission: 'settings:view', to: '/admin/notifications' },
  { title: 'Security settings', description: 'Multi-factor authentication enforcement policy (per role).', icon: <ShieldCheck size={20} />, permission: 'settings:view', to: '/admin/security' },
  { title: 'Audit log', description: 'Every money and configuration change: who, what changed, IP address and time.', icon: <ScrollText size={20} />, permission: 'audit:view', to: '/admin/audit' },
  { title: 'Send broadcast', description: 'Compose a one-off announcement to everyone, a role, or specific people.', icon: <Megaphone size={20} />, permission: 'notifications:broadcast', to: '/admin/broadcast' },
  { title: 'Commission Config', description: 'Rep rates per product type, product and client.', icon: <SlidersHorizontal size={20} />, permission: 'commission:edit', to: '/admin/commission' },
  { title: 'Product Types', description: 'The configurable product-type catalogue + commission behaviour.', icon: <Tags size={20} />, permission: 'product_types:view', to: '/admin/product-types' },
  { title: 'Clients', description: 'Partners, their products, and billing rates.', icon: <ShoppingBag size={20} />, permission: 'clients:create', to: '/admin/clients' },
  { title: 'Products', description: 'Every per-client product across all partners.', icon: <ShoppingCart size={20} />, permission: 'clients:create', to: '/admin/products' },
  { title: 'KM rates', description: 'Per-client, effective-dated kilometre rate (rep reimbursement + client bill).', icon: <Route size={20} />, permission: 'km_rates:view', to: '/admin/km-rates' },
  { title: 'Period calendars', description: 'Pay and billing cycles: start date, length and payday.', icon: <CalendarRange size={20} />, permission: 'payrun:view', to: '/admin/period-configs' },
  { title: 'Export layouts', description: 'Which columns each exported report carries, and in what order.', icon: <Columns3 size={20} />, permission: 'settings:edit', to: '/admin/export-layouts' },
  { title: 'Expense categories', description: 'Category catalogue and receipt requirements.', icon: <Receipt size={20} />, permission: 'expenses:edit' },
];

export default function AdminHomePage() {
  const { permissions } = useAuth();
  const visible = CARDS.filter((c) => permissions.has(c.permission));

  if (visible.length === 0) {
    return <AccessDenied message="You don’t have access to any administration area." />;
  }

  return (
    <div className={styles.page}>
      <PageHeader
        title="Administration"
        subtitle="Org-wide configuration. You see only the areas your role permits."
      />
      {/* Upcoming rep birthdays (renders nothing without hrm:view). 2026-11-16 */}
      <BirthdaysCard />
      <div className={styles.grid}>
        {visible.map((c) => (
          <AdminHubCard key={c.title} title={c.title} description={c.description} icon={c.icon} to={c.to} />
        ))}
      </div>
      {/* Sales need manager validation (Super Admin; hides itself without settings:edit). 2026-12-25 */}
      <SalesSettingsCard />
      {/* AI assistant on/off + model (Super Admin; hides itself without settings:view). 2026-11-16 */}
      <ChatbotSettingsCard />
    </div>
  );
}
