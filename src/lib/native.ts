// true inside the android app (capacitor puts its bridge on window). the app has no mower of its
// own, it talks to the ones the user added, over the local network
export function isApp(): boolean {
  return typeof window !== 'undefined' && !!(window as {Capacitor?: {isNativePlatform?: () => boolean}}).Capacitor?.isNativePlatform?.();
}

// the system this device runs, as far as its browser says it. an iPad asking for desktop pages passes for a Mac
export function deviceOs(): 'Android' | 'iOS' | 'macOS' | 'Windows' | 'Linux' | '' {
  const ua = navigator.userAgent;
  return /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
}

// a capacitor plugin is a proxy that answers every property, then too: a promise resolved with it takes it for another
// promise and calls then() on the native side. so it's always handed out wrapped, and never returned from an async
const plugins = new Map<string, Promise<{native: unknown}>>();
export function nativePlugin<T>(name: string): Promise<{native: T}> {
  let plugin = plugins.get(name);
  if (!plugin) plugins.set(name, (plugin = import('@capacitor/core').then(({registerPlugin}) => ({native: registerPlugin(name)}))));
  return plugin as Promise<{native: T}>;
}
