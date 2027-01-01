import {useSyncExternalStore} from 'react';

export const subscribeHash = (l: () => void) => {
  window.addEventListener('hashchange', l);
  return () => window.removeEventListener('hashchange', l);
};
// the anchor the page was opened with or a link on it led to
export const useHash = () => useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => '');
