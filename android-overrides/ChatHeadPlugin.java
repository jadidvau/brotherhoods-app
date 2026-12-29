package com.brotherhoods.app;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ChatHead")
public class ChatHeadPlugin extends Plugin {

    private static volatile ChatHeadPlugin activeInstance = null;
    private static volatile String pendingOpenTab = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.handleOnDestroy();
    }

    public static void handleOpenTabIntent(Intent intent) {
        if (intent == null) return;
        String tab = intent.getStringExtra(ChatHeadService.EXTRA_OPEN_TAB);
        if (tab == null || tab.trim().isEmpty()) return;
        String normalized = tab.trim();
        pendingOpenTab = normalized;
        intent.removeExtra(ChatHeadService.EXTRA_OPEN_TAB);

        ChatHeadPlugin instance = activeInstance;
        if (instance != null) {
            JSObject payload = new JSObject();
            payload.put("tab", normalized);
            instance.notifyListeners("openTab", payload, true);
        }
    }

    @PluginMethod
    public void canDrawOverlays(PluginCall call) {
        boolean granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || Settings.canDrawOverlays(getContext());
        JSObject result = new JSObject();
        result.put("granted", granted);
        call.resolve(result);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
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
            call.reject("Could not open overlay permission settings: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void showChatHead(PluginCall call) {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) {
            JSObject result = new JSObject();
            result.put("shown", false);
            result.put("reason", "permission_required");
            call.resolve(result);
            return;
        }

        int unreadCount = Math.max(0, call.getInt("unreadCount", 0));
        try {
            Intent intent = new Intent(context, ChatHeadService.class);
            intent.setAction(ChatHeadService.ACTION_SHOW);
            intent.putExtra(ChatHeadService.EXTRA_UNREAD_COUNT, unreadCount);
            ContextCompat.startForegroundService(context, intent);

            JSObject result = new JSObject();
            result.put("shown", true);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Could not start ChatHeadService: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void hideChatHead(PluginCall call) {
        try {
            Context context = getContext();
            Intent intent = new Intent(context, ChatHeadService.class);
            context.stopService(intent);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Could not stop ChatHeadService: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void updateBadge(PluginCall call) {
        if (!ChatHeadService.isRunning()) {
            call.resolve();
            return;
        }
        int unreadCount = Math.max(0, call.getInt("unreadCount", 0));
        try {
            Context context = getContext();
            Intent intent = new Intent(context, ChatHeadService.class);
            intent.setAction(ChatHeadService.ACTION_UPDATE_BADGE);
            intent.putExtra(ChatHeadService.EXTRA_UNREAD_COUNT, unreadCount);
            context.startService(intent);
            call.resolve();
        } catch (Exception ex) {
            call.reject("Could not update Chat Head badge: " + ex.getMessage(), ex);
        }
    }

    @PluginMethod
    public void consumeOpenTab(PluginCall call) {
        String tab = pendingOpenTab;
        pendingOpenTab = null;
        JSObject result = new JSObject();
        result.put("tab", tab);
        call.resolve(result);
    }
}
