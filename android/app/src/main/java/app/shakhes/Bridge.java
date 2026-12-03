package app.shakhes;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.webkit.JavascriptInterface;

/**
 * Bridge between the page and Android (exposed to JavaScript as "SHK").
 * Same idea as the Nabz Bazar app: the page asks Android to open a link, and Android opens it with a plain
 * ACTION_VIEW intent, so the TradingView app (or any app registered for the link) is used.
 */
class Bridge {
    private final MainActivity act;

    Bridge(MainActivity act) {
        this.act = act;
    }

    @JavascriptInterface
    public void openExternal(String url) {
        act.openExternal(url);
    }

    @JavascriptInterface
    public void copy(String text) {
        try {
            ClipboardManager cm = (ClipboardManager) act.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null && text != null) cm.setPrimaryClip(ClipData.newPlainText("symbol", text));
        } catch (Exception ignored) {
        }
    }
}
