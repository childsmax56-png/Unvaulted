// Tells the rest of the app when someone signs in or out without a page load.
// Call notifyAuthChange() after writing or clearing vg_token / vg_user.
const EVENT = 'vg-auth-changed';

export function notifyAuthChange(): void {
  window.dispatchEvent(new CustomEvent(EVENT));
}

// Also fires for sign-ins made in another tab ('storage') and by the tracker's
// own account section ('vg-synced').
export function onAuthChange(cb: () => void): () => void {
  let last = localStorage.getItem('vg_token');
  const check = () => {
    const now = localStorage.getItem('vg_token');
    if (now === last) return;
    last = now;
    cb();
  };
  const events = [EVENT, 'storage', 'vg-synced'];
  events.forEach((e) => window.addEventListener(e, check));
  return () => events.forEach((e) => window.removeEventListener(e, check));
}
