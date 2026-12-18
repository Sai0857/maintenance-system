package com.ecmms.maintenance;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import org.json.JSONException;
import org.json.JSONObject;

final class DocumentPrinting {
    private final Activity activity;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WebMessagePort bridge;
    private WebView document;
    private WebMessagePort pending;
    private final Runnable loadTimeout = () -> fail();

    DocumentPrinting(Activity activity) {
        this.activity = activity;
    }

    void attach(WebView view, Uri appOrigin) {
        detach();
        WebMessagePort[] ports = view.createWebMessageChannel();
        bridge = ports[0];
        Uri origin = Uri.parse(appOrigin.getScheme() + "://" + appOrigin.getEncodedAuthority());
        bridge.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
                if (port == bridge) receive(message);
            }
        });
        view.postWebMessage(new WebMessage("ecmms-print", new WebMessagePort[] {ports[1]}), origin);
    }

    void detach() {
        if (bridge != null) {
            bridge.close();
            bridge = null;
        }
        if (pending != null) fail();
    }

    void destroy() {
        detach();
        releaseDocument();
    }

    private void receive(WebMessage message) {
        WebMessagePort[] replies = message.getPorts();
        if (replies == null || replies.length != 1) return;
        if (document != null || !activity.hasWindowFocus()) {
            respond(replies[0], "unavailable");
            return;
        }
        pending = replies[0];
        try {
            JSONObject request = new JSONObject(message.getData());
            String title = request.getString("title");
            String html = request.getString("html");
            if (title.trim().isEmpty() || title.length() > 150 || html.isEmpty() || html.length() > 1_000_000) {
                fail();
                return;
            }
            document = new WebView(activity);
            document.getSettings().setAllowFileAccess(false);
            document.getSettings().setAllowContentAccess(false);
            document.getSettings().setBlockNetworkLoads(true);
            document.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    if (view == document && pending != null) openPrintDialog(view, title);
                }
            });
            handler.postDelayed(loadTimeout, 10000);
            document.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        } catch (JSONException | RuntimeException error) {
            fail();
        }
    }

    private void openPrintDialog(WebView view, String title) {
        handler.removeCallbacks(loadTimeout);
        try {
            PrintManager manager = activity.getSystemService(PrintManager.class);
            if (manager == null || !activity.hasWindowFocus()) {
                fail();
                return;
            }
            PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(title);
            manager.print(title, new PrintDocumentAdapter() {
                @Override
                public void onStart() {
                    adapter.onStart();
                }

                @Override
                public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                        CancellationSignal cancellation, LayoutResultCallback callback, Bundle extras) {
                    adapter.onLayout(oldAttributes, newAttributes, cancellation, callback, extras);
                }

                @Override
                public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                        CancellationSignal cancellation, WriteResultCallback callback) {
                    adapter.onWrite(pages, destination, cancellation, callback);
                }

                @Override
                public void onFinish() {
                    try {
                        adapter.onFinish();
                    } finally {
                        if (view == document) releaseDocument();
                    }
                }
            }, new PrintAttributes.Builder().build());
            finishRequest("opened");
        } catch (RuntimeException error) {
            fail();
        }
    }

    private void fail() {
        finishRequest("unavailable");
        releaseDocument();
    }

    private void finishRequest(String result) {
        handler.removeCallbacks(loadTimeout);
        WebMessagePort reply = pending;
        pending = null;
        if (reply != null) respond(reply, result);
    }

    private void releaseDocument() {
        if (document != null) {
            WebView view = document;
            document = null;
            view.destroy();
        }
    }

    private static void respond(WebMessagePort port, String result) {
        try {
            port.postMessage(new WebMessage(result));
        } catch (IllegalStateException ignored) {
            // The dashboard can close its channel while Android prepares a document.
        } finally {
            port.close();
        }
    }
}
