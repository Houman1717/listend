import { supabase } from '@/lib/supabase';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

/**
 * Has the server check this account's subscription with RevenueCat and switch
 * Pro on in the database. False if it couldn't or didn't; RevenueCat's webhook
 * covers that, and so does the next launch.
 */
export async function syncProWithServer(userId: string): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token || session.user.id !== userId) return false;
    const res = await fetch(`${API_URL}/api/pro/sync`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    if (!res.ok) {
      console.warn('[RevenueCat] Pro sync failed:', res.status);
      return false;
    }
    return !!(await res.json()).is_pro;
  } catch (e) {
    console.warn('[RevenueCat] Pro sync error:', (e as Error)?.message);
    return false;
  }
}
