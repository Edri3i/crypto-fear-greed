package app.shakhes;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Shell of the Shakhes app, built the same way as the Nabz Bazar app:
 * a WebView, a JavaScript bridge ("SHK") and external links opened with a plain ACTION_VIEW intent.
 */
public class MainActivity extends Activity {
    private static final String URL = "https://edri3i.github.io/crypto-fear-greed/";
    private static final String HOST = "edri3i.github.io";
    private WebView web;
    private Bridge bridge;
    private ConnectivityManager.NetworkCallback netCb;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(Color.parseColor("#1C1C1F"));
        getWindow().setNavigationBarColor(Color.parseColor("#1C1C1F"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#232326"));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);

        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "SHK");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String sc = u.getScheme();
                String host = u.getHost() == null ? "" : u.getHost();
                if (("http".equals(sc) || "https".equals(sc)) && !host.equals(HOST)) {
                    openExternal(u.toString());
                    return true;
                }
                return false;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    v.loadData("<html dir='rtl'><body style='background:#232326;color:#ececf1;font-family:sans-serif;text-align:center;padding-top:30vh'>"
                            + "<h3>اتصال به اینترنت برقرار نیست</h3><p>اینترنت را بررسی کنید و دوباره برنامه را باز کنید.</p></body></html>",
                            "text/html; charset=utf-8", "UTF-8");
                }
            }
        });
        setContentView(web);

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(URL);
        }
        watchNetwork();
    }

    /** Opens a link with a plain ACTION_VIEW intent, exactly as the Nabz Bazar app does. */
    void openExternal(String url) {
        if (url == null || !url.matches("(?i)^https?://.*")) return;
        runOnUiThread(() -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
            }
        });
    }

    private void js(String code) {
        if (web == null) return;
        web.post(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    private String netState() {
        try {
            ConnectivityManager cm = getSystemService(ConnectivityManager.class);
            Network n = cm.getActiveNetwork();
            NetworkCapabilities c = n == null ? null : cm.getNetworkCapabilities(n);
            if (c == null) return "{\"online\":false,\"vpn\":false}";
            return "{\"online\":true,\"vpn\":" + c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) + "}";
        } catch (Exception e) {
            return "{\"online\":true,\"vpn\":false}";
        }
    }

    private void watchNetwork() {
        try {
            ConnectivityManager cm = getSystemService(ConnectivityManager.class);
            netCb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onCapabilitiesChanged(Network n, NetworkCapabilities c) {
                    js("window.SHKnet&&SHKnet(" + netState() + ")");
                }

                @Override
                public void onLost(Network n) {
                    js("window.SHKnet&&SHKnet(" + netState() + ")");
                }
            };
            cm.registerDefaultNetworkCallback(netCb);
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
        } else {
            moveTaskToBack(true);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        try {
            if (netCb != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(netCb);
        } catch (Exception ignored) {
        }
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
