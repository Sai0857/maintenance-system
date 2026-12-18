package com.ecmms.maintenance;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

final class ReportDownloads {
    private static final int SAVE_REPORT = 4;
    private static final String CSV = "text/csv";
    private static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private final Activity activity;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private WebMessagePort bridge;
    private Job active;

    ReportDownloads(Activity activity) {
        this.activity = activity;
    }

    void attach(WebView view, Uri appOrigin) {
        if (bridge != null) bridge.close();
        WebMessagePort[] ports = view.createWebMessageChannel();
        bridge = ports[0];
        Uri origin = Uri.parse(appOrigin.getScheme() + "://" + appOrigin.getEncodedAuthority());
        bridge.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
                if (port == bridge) receive(origin, message);
            }
        });
        view.postWebMessage(new WebMessage("ecmms-report-download", new WebMessagePort[] {ports[1]}), origin);
    }

    void detach() {
        if (bridge != null) {
            bridge.close();
            bridge = null;
        }
        if (active != null) active.canceled = true;
    }

    void destroy() {
        detach();
        worker.shutdownNow();
    }

    private void receive(Uri origin, WebMessage message) {
        WebMessagePort[] replies = message.getPorts();
        if (replies == null || replies.length != 1) return;
        WebMessagePort reply = replies[0];
        if (active != null) {
            respond(reply, "A report is already being saved.");
            return;
        }
        try {
            JSONObject request = new JSONObject(message.getData());
            Uri url = origin.buildUpon().path("/api/analytics/export")
                    .encodedQuery(request.getString("query")).build();
            String format = url.getQueryParameter("format");
            String token = request.getString("token");
            if (!("csv".equals(format) || "xlsx".equals(format))
                    || !token.matches("[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+")) {
                respond(reply, "Invalid report request.");
                return;
            }
            Job job = new Job(url, token, format, reply);
            active = job;
            reply.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override
                public void onMessage(WebMessagePort port, WebMessage incoming) {
                    if ("cancel".equals(incoming.getData())) job.canceled = true;
                }
            });
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                download(job, null);
            } else {
                Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(job.mime)
                        .putExtra(Intent.EXTRA_TITLE, job.fileName);
                activity.startActivityForResult(picker, SAVE_REPORT);
            }
        } catch (JSONException | RuntimeException error) {
            active = null;
            respond(reply, "Couldn’t start saving the report.");
        }
    }

    boolean onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != SAVE_REPORT) return false;
        Job job = active;
        if (job == null) return true;
        if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
            download(job, data.getData());
        } else {
            finish(job, "canceled");
        }
        return true;
    }

    private void download(Job job, Uri selectedFile) {
        worker.execute(() -> {
            ContentResolver resolver = activity.getContentResolver();
            Uri destination = selectedFile;
            HttpURLConnection connection = null;
            String result = "Couldn’t save the report. Try again.";
            boolean saved = false;
            try {
                checkActive(job);
                connection = (HttpURLConnection) new URL(job.url.toString()).openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(45000);
                connection.setRequestProperty("Authorization", "Bearer " + job.token);
                connection.setRequestProperty("Accept", job.mime);
                int status = connection.getResponseCode();
                String mime = connection.getContentType();
                if (status == 401 || status == 403) {
                    result = "You don’t have access to this report. Sign in again and retry.";
                    throw new IOException("Report access denied");
                }
                if (status != 200 || mime == null || !job.mime.equalsIgnoreCase(mime.split(";", 2)[0].trim())) {
                    throw new IOException("Unexpected report response");
                }
                checkActive(job);
                if (destination == null) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, job.fileName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, job.mime);
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    destination = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (destination == null) throw new IOException("Downloads is unavailable");
                }
                try (InputStream input = connection.getInputStream();
                     OutputStream output = resolver.openOutputStream(destination, "wt")) {
                    if (output == null) throw new IOException("Couldn’t open report destination");
                    byte[] bytes = new byte[16384];
                    for (int read; (read = input.read(bytes)) != -1;) {
                        checkActive(job);
                        output.write(bytes, 0, read);
                    }
                }
                checkActive(job);
                if (selectedFile == null) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    if (resolver.update(destination, values, null, null) != 1) {
                        throw new IOException("Couldn’t publish report");
                    }
                }
                saved = true;
                result = selectedFile == null ? "downloads" : "file";
            } catch (IOException | RuntimeException error) {
                if (job.canceled) result = "canceled";
            } finally {
                if (connection != null) connection.disconnect();
                if (!saved && destination != null) {
                    try {
                        resolver.delete(destination, null, null);
                    } catch (RuntimeException ignored) {
                        // The document provider might not allow removal of a failed save.
                    }
                }
            }
            String outcome = result;
            activity.runOnUiThread(() -> finish(job, outcome));
        });
    }

    private static void checkActive(Job job) throws IOException {
        if (job.canceled || Thread.currentThread().isInterrupted()) throw new IOException("Canceled");
    }

    private void finish(Job job, String result) {
        if (active == job) active = null;
        respond(job.reply, result);
    }

    private static void respond(WebMessagePort reply, String result) {
        try {
            reply.postMessage(new WebMessage(result));
        } catch (IllegalStateException ignored) {
            // The page may have closed the reply port while downloading.
        } finally {
            reply.close();
        }
    }

    private static final class Job {
        final Uri url;
        final String token;
        final String fileName;
        final String mime;
        final WebMessagePort reply;
        volatile boolean canceled;

        Job(Uri url, String token, String format, WebMessagePort reply) {
            this.url = url;
            this.token = token;
            this.reply = reply;
            fileName = "ecmms-report." + format;
            mime = "csv".equals(format) ? CSV : XLSX;
        }
    }
}
