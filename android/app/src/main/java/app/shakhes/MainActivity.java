package app.shakhes;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String URL = "https://edri3i.github.io/crypto-fear-greed/";
    private static final String HOST = "edri3i.github.io";
    private static final String TV_PKG = "com.tradingview.tradingviewapp";
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#232326"));
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                String scheme = u.getScheme() == null ? "" : u.getScheme();
                String host = u.getHost() == null ? "" : u.getHost();

                // intent:// links: open the target app, else its main screen, else the fallback web page
                if (scheme.equals("intent")) {
                    try {
                        Intent it = Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME);
                        it.addCategory(Intent.CATEGORY_BROWSABLE);
                        it.setComponent(null);
                        it.setSelector(null);
                        try {
                            startActivity(it);
                        } catch (ActivityNotFoundException e) {
                            String fb = it.getStringExtra("browser_fallback_url");
                            if (!openAppHome(it.getPackage()) && fb != null) openExternal(Uri.parse(fb));
                        }
                    } catch (Exception e) {
                        // ignore malformed link
                    }
                    return true;
                }

                if (!(scheme.equals("http") || scheme.equals("https")) || host.equals(HOST)) {
                    return false;
                }
                // TradingView links: app with the chart link, else the app's home screen (the page already copied the symbol), else browser
                if (host.equals("tradingview.com") || host.endsWith(".tradingview.com")) {
                    Intent it = new Intent(Intent.ACTION_VIEW, u);
                    it.setPackage(TV_PKG);
                    try {
                        startActivity(it);
                        return true;
                    } catch (ActivityNotFoundException e) {
                        if (openAppHome(TV_PKG)) return true;
                    }
                }
                openExternal(u);
                return true;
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

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(URL);
        }
    }

    private boolean openAppHome(String pkg) {
        if (pkg == null) return false;
        try {
            Intent launch = getPackageManager().getLaunchIntentForPackage(pkg);
            if (launch == null) return false;
            startActivity(launch);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void openExternal(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (Exception e) {
            // no app can handle it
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
            super.onBackPressed();
        }
    }
}
