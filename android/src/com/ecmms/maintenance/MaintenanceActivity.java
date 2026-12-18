package com.ecmms.maintenance;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.util.Arrays;
import java.util.Collections;

public final class MaintenanceActivity extends Activity {
    private static final Uri USB_ORIGIN = Uri.parse("http://127.0.0.1:5173/");
    private static final int CAMERA = 1;
    private static final int LOCATION = 2;
    private static final int PICK_PHOTOS = 3;
    private WebView browser;
    private View connectionNotice;
    private PermissionRequest cameraRequest;
    private ValueCallback<Uri[]> photoResult;
    private GeolocationPermissions.Callback locationResult;
    private String locationOrigin;
    private Uri appOrigin;
    private Uri preferredOrigin;
    private TextView connectionMessage;
    private Button switchConnection;
    private final Handler connectionTimer = new Handler(Looper.getMainLooper());
    private final ReportDownloads reportDownloads = new ReportDownloads(this);
    private final DocumentPrinting documentPrinting = new DocumentPrinting(this);
    private final Runnable connectionTimedOut = this::showConnectionNotice;
    private final Runnable retryConnection = () -> loadDashboard(false);
    private boolean inForeground;
    private boolean mainFrameFailed;
    private boolean allowDebugConnection;
    private boolean backPending;
    private int backGeneration;
    private OnBackInvokedCallback systemBack;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        preferredOrigin = Uri.parse(getString(R.string.maintenance_url));
        allowDebugConnection = getResources().getBoolean(R.bool.allow_debug_connection);
        appOrigin = allowDebugConnection && getIntent().getBooleanExtra("ecmms_adb", false)
                ? USB_ORIGIN : preferredOrigin;
        getWindow().setStatusBarColor(Color.rgb(29, 78, 216));
        browser = new WebView(this);
        browser.setBackgroundColor(getColor(R.color.workspace_background));
        browser.getSettings().setUserAgentString(browser.getSettings().getUserAgentString() + " ECMMSNativeReports ECMMSNativePrint");
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);

        FrameLayout content = new FrameLayout(this);
        content.addView(browser, new FrameLayout.LayoutParams(-1, -1));
        connectionNotice = makeConnectionNotice();
        content.addView(connectionNotice, new FrameLayout.LayoutParams(-1, -1));
        setContentView(content);

        browser.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                resetBackRequest();
                reportDownloads.detach();
                documentPrinting.detach();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!mainFrameFailed && isAppOrigin(Uri.parse(url))) {
                    reportDownloads.attach(view, appOrigin);
                    documentPrinting.attach(view, appOrigin);
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return request.isForMainFrame() && !isAppOrigin(request.getUrl());
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && isAppOrigin(request.getUrl())) showConnectionNotice();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && isAppOrigin(request.getUrl())) showConnectionNotice();
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                if (isAppOrigin(Uri.parse(url)) && !mainFrameFailed) {
                    connectionTimer.removeCallbacks(connectionTimedOut);
                    connectionTimer.removeCallbacks(retryConnection);
                    connectionNotice.setVisibility(View.GONE);
                }
            }
        });
        browser.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (!isAppOrigin(request.getOrigin()) ||
                        !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
                    request.deny();
                    return;
                }
                if (hasPermission(Manifest.permission.CAMERA)) {
                    request.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    return;
                }
                if (cameraRequest != null) cameraRequest.deny();
                cameraRequest = request;
                requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (cameraRequest == request) cameraRequest = null;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (photoResult != null) photoResult.onReceiveValue(null);
                photoResult = callback;
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try {
                    startActivityForResult(picker, PICK_PHOTOS);
                } catch (ActivityNotFoundException error) {
                    photoResult = null;
                    callback.onReceiveValue(null);
                }
                return true;
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                if (!isAppOrigin(Uri.parse(origin)) || hasPermission(Manifest.permission.ACCESS_COARSE_LOCATION)) {
                    callback.invoke(origin, isAppOrigin(Uri.parse(origin)), false);
                    return;
                }
                locationOrigin = origin;
                locationResult = callback;
                requestPermissions(new String[] {Manifest.permission.ACCESS_COARSE_LOCATION}, LOCATION);
            }
        });
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            systemBack = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, systemBack);
        }
        openDashboard();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (allowDebugConnection && intent.getBooleanExtra("ecmms_adb", false)) {
            appOrigin = USB_ORIGIN;
            openDashboard();
        }
    }

    private View makeConnectionNotice() {
        LinearLayout notice = new LinearLayout(this);
        notice.setOrientation(LinearLayout.VERTICAL);
        notice.setGravity(Gravity.CENTER);
        notice.setPadding(48, 24, 48, 24);
        notice.setBackgroundColor(getColor(R.color.workspace_background));
        connectionMessage = new TextView(this);
        connectionMessage.setGravity(Gravity.CENTER);
        connectionMessage.setTextSize(17);
        notice.addView(connectionMessage);
        Button retry = new Button(this);
        retry.setText("Retry connection");
        retry.setOnClickListener(view -> openDashboard());
        notice.addView(retry);
        if (allowDebugConnection && !USB_ORIGIN.equals(preferredOrigin)) {
            switchConnection = new Button(this);
            switchConnection.setOnClickListener(view -> {
                appOrigin = USB_ORIGIN.equals(appOrigin) ? preferredOrigin : USB_ORIGIN;
                openDashboard();
            });
            notice.addView(switchConnection);
        }
        return notice;
    }

    private boolean hasPermission(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean isAppOrigin(Uri uri) {
        return appOrigin.getScheme().equals(uri.getScheme()) && appOrigin.getHost().equals(uri.getHost())
                && appOrigin.getPort() == uri.getPort();
    }

    private void openDashboard() {
        loadDashboard(true);
    }

    private void loadDashboard(boolean hideNotice) {
        boolean usb = USB_ORIGIN.equals(appOrigin);
        connectionMessage.setText(usb
                ? "Can’t connect to Maintenance. Check the computer’s server and reconnect Android Wireless Debugging or USB."
                : getString(R.string.connection_help));
        if (switchConnection != null) switchConnection.setText(usb ? "Try direct Wi-Fi" : "Use debugging connection");
        connectionTimer.removeCallbacks(connectionTimedOut);
        connectionTimer.removeCallbacks(retryConnection);
        mainFrameFailed = false;
        if (hideNotice) connectionNotice.setVisibility(View.GONE);
        connectionTimer.postDelayed(connectionTimedOut, 12000);
        browser.loadUrl(appOrigin.toString(), Collections.singletonMap("Cache-Control", "no-cache"));
    }

    private void showConnectionNotice() {
        if (mainFrameFailed) return;
        mainFrameFailed = true;
        connectionTimer.removeCallbacks(connectionTimedOut);
        connectionNotice.setVisibility(View.VISIBLE);
        browser.stopLoading();
        if (inForeground) connectionTimer.postDelayed(retryConnection, 5000);
    }

    @Override
    protected void onResume() {
        super.onResume();
        inForeground = true;
        if (mainFrameFailed) loadDashboard(false);
    }

    @Override
    protected void onPause() {
        inForeground = false;
        resetBackRequest();
        connectionTimer.removeCallbacks(retryConnection);
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        boolean allowed = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == CAMERA && cameraRequest != null) {
            if (allowed) cameraRequest.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else cameraRequest.deny();
            cameraRequest = null;
        }
        if (requestCode == LOCATION && locationResult != null) {
            locationResult.invoke(locationOrigin, allowed, false);
            locationResult = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (reportDownloads.onActivityResult(requestCode, resultCode, data)) return;
        if (requestCode != PICK_PHOTOS || photoResult == null) return;
        Uri[] uris = null;
        if (resultCode == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int index = 0; index < uris.length; index++) {
                    uris[index] = data.getClipData().getItemAt(index).getUri();
                }
            } else if (data.getData() != null) {
                uris = new Uri[] {data.getData()};
            }
        }
        photoResult.onReceiveValue(uris);
        photoResult = null;
    }

    @Override
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (backPending || !inForeground) return;
        String current = browser.getUrl();
        if (current == null || mainFrameFailed || !isAppOrigin(Uri.parse(current))) {
            moveTaskToBack(true);
            return;
        }

        int generation = ++backGeneration;
        backPending = true;
        browser.evaluateJavascript(
                "typeof window.ecmmsHandleBack === 'function' ? window.ecmmsHandleBack() : false",
                handled -> {
                    if (!inForeground || generation != backGeneration) return;
                    backPending = false;
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
    }

    private void resetBackRequest() {
        backPending = false;
        backGeneration++;
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && systemBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(systemBack);
        }
        reportDownloads.destroy();
        documentPrinting.destroy();
        connectionTimer.removeCallbacks(connectionTimedOut);
        connectionTimer.removeCallbacks(retryConnection);
        if (photoResult != null) photoResult.onReceiveValue(null);
        if (cameraRequest != null) cameraRequest.deny();
        if (locationResult != null) locationResult.invoke(locationOrigin, false, false);
        browser.destroy();
        super.onDestroy();
    }
}
