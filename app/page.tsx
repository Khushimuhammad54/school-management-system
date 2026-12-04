import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getUserByToken, SESSION_COOKIE } from '@/lib/auth';

export default async function HomePage() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = token ? getUserByToken(token) : null;
  redirect(user ? '/dashboard' : '/login');
}
