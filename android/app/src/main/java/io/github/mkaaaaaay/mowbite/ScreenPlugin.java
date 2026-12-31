package io.github.mkaaaaaay.mowbite;

import android.os.Handler;
import android.os.Looper;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// The screen stays on while the page keeps asking for it (src/lib/screenOn.ts), and is let go of on its own once it doesn't
@CapacitorPlugin(name = "MowbiteScreen")
public class ScreenPlugin extends Plugin {

    private static final long HOLD_MS = 5000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable letGo = () -> getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

    @PluginMethod
    public void stayOn(PluginCall call) {
        main.post(() -> {
            main.removeCallbacks(letGo);
            getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            main.postDelayed(letGo, HOLD_MS);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacksAndMessages(null);
    }
}
