import {MANUAL_PAGE} from './manualMowing';

// the pages without a tab of their own: the tab each belongs to is marked there (Nav), the arrow by the title leads to it
const PARENT: Record<string, string> = {'/record': '/map', [MANUAL_PAGE]: '/', '/setup': '/settings', '/calibration': '/settings', '/expert': '/settings'};

// a page's path without the static export's slash at the end
export const barePath = (path: string) => path.replace(/(.)\/$/, '$1');

// the tab a page belongs to, none for a tab itself
export const parentTab = (path: string): string | undefined => PARENT[barePath(path)];
