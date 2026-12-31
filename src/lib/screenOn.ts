import {isApp, nativePlugin} from './native';

// the phone's screen stays on for the next 5 s (ScreenPlugin.java), in the android app alone: a browser allows it over https only
export function keepScreenOn() {
  if (!isApp()) return;
  nativePlugin<{stayOn(): Promise<void>}>('MowbiteScreen')
    .then(({native}) => native.stayOn())
    // (an app too old to know it)
    .catch(() => {});
}
