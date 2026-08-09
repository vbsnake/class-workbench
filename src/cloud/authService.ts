import { supabase } from './supabaseClient';

function requireClient() {
  if (!supabase) throw new Error('云端尚未配置，请先填写 .env.local');
  return supabase;
}

export const authService = {
  async signIn(email: string, password: string) {
    const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    return data;
  },
  async signUp(email: string, password: string) {
    const redirectTo = import.meta.env.VITE_AUTH_REDIRECT_URL || window.location.origin;
    const { data, error } = await requireClient().auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirectTo }
    });
    if (error) throw new Error(error.message);
    return data;
  },
  async resetPassword(email: string) {
    const redirectTo = import.meta.env.VITE_AUTH_REDIRECT_URL || `${window.location.origin}/auth/reset`;
    const { error } = await requireClient().auth.resetPasswordForEmail(email, { redirectTo });
    if (error) throw new Error(error.message);
  },
  async updatePassword(password: string) {
    const { error } = await requireClient().auth.updateUser({ password });
    if (error) throw new Error(error.message);
  },
  async signOut() {
    const { error } = await requireClient().auth.signOut({ scope: 'local' });
    if (error) throw new Error(error.message);
  },
  async deleteAccount(email: string, password: string) {
    const client = requireClient();
    const { error: authError } = await client.auth.signInWithPassword({ email, password });
    if (authError) throw new Error('密码验证失败');
    const { error } = await client.rpc('delete_current_account');
    if (error) throw new Error(error.message);
    await client.auth.signOut({ scope: 'local' });
  },
  async session() {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    return data.session;
  }
};
