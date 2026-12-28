package com.brotherhoods.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    private static final int MAX_REDIRECTS = 8;
    private static final int CONNECT_TIMEOUT_MS = 20000;
    private static final int READ_TIMEOUT_MS = 60000;

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String urlString = call.getString("url");
        String fileName = call.getString("fileName", "brotherhoods-update.apk");

        if (urlString == null || urlString.trim().isEmpty()) {
            call.reject("APK URL is required.");
            return;
        }
        String trimmedUrl = urlString.trim();
        if (!trimmedUrl.startsWith("https://") && !trimmedUrl.startsWith("http://")) {
            call.reject("Invalid APK URL scheme.");
            return;
        }

        Context context = getContext();
        if (!ensureInstallPermission(context, call)) {
            return;
        }

        String safeName = sanitizeFileName(fileName);

        new Thread(() -> {
            File targetDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (targetDir == null) {
                targetDir = context.getCacheDir();
            }
            if (!targetDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                targetDir.mkdirs();
            }
            File outputFile = new File(targetDir, safeName);
            if (outputFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                outputFile.delete();
            }

            HttpURLConnection connection = null;
            InputStream input = null;
            FileOutputStream output = null;

            try {
                String currentUrl = trimmedUrl;
                int status = 0;

                for (int i = 0; i < MAX_REDIRECTS; i++) {
                    URL url = new URL(currentUrl);
                    connection = (HttpURLConnection) url.openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
                    connection.setReadTimeout(READ_TIMEOUT_MS);
                    connection.setRequestProperty("User-Agent", "BrotherhoodsApp-AndroidUpdater");
                    connection.setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream, */*");
                    connection.connect();

                    status = connection.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_PERM
                            || status == HttpURLConnection.HTTP_MOVED_TEMP
                            || status == HttpURLConnection.HTTP_SEE_OTHER
                            || status == 307
                            || status == 308) {
                        String location = connection.getHeaderField("Location");
                        connection.disconnect();
                        if (location == null || location.isEmpty()) {
                            throw new IllegalStateException("Redirect missing Location header");
                        }
                        currentUrl = new URL(url, location).toString();
                        continue;
                    }
                    break;
                }

                if (status < 200 || status >= 300 || connection == null) {
                    throw new IllegalStateException("Server returned HTTP " + status);
                }

                long totalBytes = connection.getContentLengthLong();
                input = new BufferedInputStream(connection.getInputStream());
                output = new FileOutputStream(outputFile);

                byte[] buffer = new byte[16 * 1024];
                long receivedBytes = 0;
                int bytesRead;
                int lastPercent = -1;
                long lastEmitMs = 0L;

                while ((bytesRead = input.read(buffer)) != -1) {
                    output.write(buffer, 0, bytesRead);
                    receivedBytes += bytesRead;

                    long now = System.currentTimeMillis();
                    int percent = totalBytes > 0
                            ? (int) Math.min(99, (receivedBytes * 100L) / totalBytes)
                            : Math.min(95, (int) ((receivedBytes / (1024 * 1024)) * 5) + 10);

                    if (percent != lastPercent || now - lastEmitMs > 250) {
                        lastPercent = percent;
                        lastEmitMs = now;
                        JSObject event = new JSObject();
                        event.put("percent", percent);
                        event.put("receivedBytes", receivedBytes);
                        if (totalBytes > 0) {
                            event.put("totalBytes", totalBytes);
                        }
                        notifyListeners("progress", event);
                    }
                }

                output.flush();
                output.close();
                output = null;
                input.close();
                input = null;

                if (!outputFile.exists() || outputFile.length() < 1024) {
                    throw new IllegalStateException("Downloaded APK file is empty or corrupted.");
                }

                JSObject doneEvent = new JSObject();
                doneEvent.put("percent", 100);
                doneEvent.put("receivedBytes", outputFile.length());
                doneEvent.put("totalBytes", outputFile.length());
                notifyListeners("progress", doneEvent);

                launchPackageInstaller(context, outputFile, call);
            } catch (Exception ex) {
                if (outputFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outputFile.delete();
                }
                call.reject("Download failed: " + ex.getMessage(), ex);
            } finally {
                try {
                    if (output != null) output.close();
                } catch (Exception ignored) {
                }
                try {
                    if (input != null) input.close();
                } catch (Exception ignored) {
                }
                if (connection != null) {
                    connection.disconnect();
                }
            }
        }).start();
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String rawPath = call.getString("filePath");
        if (rawPath == null || rawPath.trim().isEmpty()) {
            call.reject("APK filePath is required.");
            return;
        }

        Context context = getContext();
        if (!ensureInstallPermission(context, call)) {
            return;
        }

        try {
            File apkFile;
            if (rawPath.startsWith("file://")) {
                apkFile = new File(Uri.parse(rawPath).getPath());
            } else {
                apkFile = new File(rawPath);
            }

            if (!apkFile.exists() || apkFile.length() < 1024) {
                call.reject("APK file not found or invalid: " + rawPath);
                return;
            }

            launchPackageInstaller(context, apkFile, call);
        } catch (Exception ex) {
            call.reject("Install launch failed: " + ex.getMessage(), ex);
        }
    }

    private boolean ensureInstallPermission(Context context, PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!context.getPackageManager().canRequestPackageInstalls()) {
                try {
                    Intent settingsIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + context.getPackageName())
                    );
                    settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(settingsIntent);
                } catch (Exception ignored) {
                }
                JSObject result = new JSObject();
                result.put("status", "permission_required");
                call.resolve(result);
                return false;
            }
        }
        return true;
    }

    private void launchPackageInstaller(Context context, File apkFile, PluginCall call) {
        try {
            String authority = context.getPackageName() + ".fileprovider";
            Uri contentUri = FileProvider.getUriForFile(context, authority, apkFile);

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(installIntent);

            JSObject result = new JSObject();
            result.put("status", "installer");
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Could not launch Android installer: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context context = getContext();
        boolean notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context);
        boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.getPackageManager().canRequestPackageInstalls();

        JSObject result = new JSObject();
        result.put("notificationsEnabled", notificationsEnabled);
        result.put("overlayGranted", overlayGranted);
        result.put("canInstallPackages", canInstall);
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Context context = getContext();
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Could not open notification settings: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Context context = getContext();
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + context.getPackageName())
                );
            } else {
                intent = new Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + context.getPackageName())
                );
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Could not open overlay settings: " + ex.getMessage(), ex);
        }
    }

    private String sanitizeFileName(String name) {
        String safe = (name == null ? "" : name).replaceAll("[^a-zA-Z0-9._-]", "");
        if (!safe.toLowerCase().endsWith(".apk") || safe.length() < 5) {
            return "brotherhoods-update.apk";
        }
        return safe;
    }
}
