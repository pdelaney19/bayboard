// Cloud backend: Supabase (Postgres + logins + file storage + live updates).
// Everything the app needs from the cloud goes through this small interface, so the
// sync engine and screens never talk to Supabase directly.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

const fail = error => { const e = new Error(error.message || 'Cloud error'); e.code = error.code; throw e; };

export function createSupabaseBackend(url, anonKey) {
  const sb = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'bayboard.auth' },
  });
  let userId = null;

  const api = {
    kind: 'supabase',

    // ---- Logins ----
    async getUser() {
      const { data } = await sb.auth.getSession();
      userId = data.session?.user?.id || null;
      return data.session?.user ? { id: data.session.user.id, email: data.session.user.email } : null;
    },
    onAuthChange(cb) {
      sb.auth.onAuthStateChange((event, session) => cb(event, session?.user ? { id: session.user.id, email: session.user.email } : null));
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) fail(error);
    },
    async signUp(email, password) {
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) fail(error);
      return { needsConfirm: !data.session };
    },
    async resetPassword(email) {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '#/new-password' });
      if (error) fail(error);
    },
    async setPassword(password) {
      const { error } = await sb.auth.updateUser({ password });
      if (error) fail(error);
    },
    async signOut() { await sb.auth.signOut(); },

    // ---- Shop membership ----
    async membership() {
      const u = await api.getUser();
      if (!u) return null;
      const { data, error } = await sb.from('members').select('shop_id, role, name, email, shops(name, join_code, inbox_key)').eq('user_id', u.id).maybeSingle();
      if (error) fail(error);
      return data ? { shopId: data.shop_id, role: data.role, name: data.name, email: data.email, shopName: data.shops?.name, joinCode: data.shops?.join_code, inboxKey: data.shops?.inbox_key } : null;
    },
    async members() {
      const { data, error } = await sb.from('members').select('user_id, name, email, role, created_at').order('created_at');
      if (error) fail(error);
      return data;
    },
    async updateMember(userId, patch) {
      const { error } = await sb.from('members').update(patch).eq('user_id', userId);
      if (error) fail(error);
    },
    async removeMember(userId) {
      const { error } = await sb.from('members').delete().eq('user_id', userId);
      if (error) fail(error);
    },
    async rpc(fn, args) {
      const { data, error } = await sb.rpc(fn, args);
      if (error) fail(error);
      return data;
    },

    // ---- Records ----
    async pull(shopId, since, limit) {
      let q = sb.from('records').select('collection, id, data, deleted, updated_at').eq('shop_id', shopId).order('updated_at').limit(limit);
      if (since) q = q.gte('updated_at', since);
      const { data, error } = await q;
      if (error) fail(error);
      return data;
    },
    async count(shopId) {
      const { count, error } = await sb.from('records').select('id', { count: 'exact', head: true }).eq('shop_id', shopId);
      if (error) fail(error);
      return count || 0;
    },
    async push(shopId, rows) {
      const { error } = await sb.from('records').upsert(rows.map(r => ({ ...r, shop_id: shopId })), { onConflict: 'shop_id,collection,id' });
      if (error) fail(error);
    },
    subscribe(shopId, onRow) {
      sb.channel('records-' + shopId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'records', filter: 'shop_id=eq.' + shopId }, p => { if (p.new && p.new.collection) onRow(p.new); })
        .subscribe();
    },

    // ---- Files (photos, signatures, scan reports) ----
    async upload(path, blob) {
      const { error } = await sb.storage.from('files').upload(path, blob, { upsert: true, contentType: blob.type || 'application/octet-stream' });
      if (error) fail(error);
    },
    async download(path) {
      const { data, error } = await sb.storage.from('files').download(path);
      if (error) return null;
      return data;
    },
  };
  return api;
}
