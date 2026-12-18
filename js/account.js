'use strict';

let accountClient;
let accountUser;
let changingAccount = false;
let accountWords = new Map();
let accountTargets;
const accountConfigured = Boolean(supabaseConfig.url && supabaseConfig.publishableKey);

async function initializeAccount() {
  if (!accountConfigured) return;
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
  accountClient = createClient(supabaseConfig.url, supabaseConfig.publishableKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  const { data, error } = await accountClient.auth.getSession();
  if (error) throw error;
  accountUser = data.session?.user;
  accountClient.auth.onAuthStateChange((event, session) => {
    if (!changingAccount && (event === 'SIGNED_IN' || event === 'SIGNED_OUT')
      && session?.user?.id !== accountUser?.id) {
      // Changing accounts invalidates any questions already on screen.
      location.reload();
    }
  });
}

async function loadAccountProgress() {
  await authReady;
  if (!accountUser) return;
  if (typeof syncCourse !== 'undefined') {
    // Defer scripts can finish fetching at different times.
    if (typeof topics === 'undefined') await new Promise(resolve=>document.addEventListener('DOMContentLoaded',resolve,{once:true}));
    try { await syncCourse.open(); return; }
    catch (error) {
      // Existing installations keep the original RPCs until the migration is deployed.
      if (error.code !== 'PGRST202') throw error;
      const notice = document.getElementById('sync-status');
      if (notice) notice.textContent = 'Синхронізація з iPhone ще не підключена. Гостьові дані залишилися у браузері.';
    }
  }
  const snapshot = await accountRpc('oqaats_snapshot');
  accountWords = new Map(Object.entries(snapshot.words));
  accountTargets = snapshot.targets;
}

async function accountRpc(name, args) {
  const { data, error } = await accountClient.rpc(name, args);
  if (error) throw error;
  return data;
}

const authReady = initializeAccount();
const accountReady = loadAccountProgress();
accountReady.catch(() => {});

if (accountConfigured) {
  // A restored page must reload its account and progress after navigation.
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
}
