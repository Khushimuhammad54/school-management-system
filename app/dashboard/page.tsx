import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getUserByToken, SESSION_COOKIE } from '@/lib/auth';
import DashboardShell from '@/components/shared/DashboardShell';

export default async function DashboardPage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? getUserByToken(token) : null;
  if (!user) redirect('/login');
  return <DashboardShell user={user} />;
}
