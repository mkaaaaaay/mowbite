export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// an address without spaces around it and slashes at its end
export const bareUrl = (s: string) => s.trim().replace(/\/+$/, '');
