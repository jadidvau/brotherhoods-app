package com.brotherhoods.app;

import android.animation.ValueAnimator;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;

public class ChatHeadService extends Service {

    public static final String ACTION_SHOW = "com.brotherhoods.app.CHAT_HEAD_SHOW";
    public static final String ACTION_UPDATE_BADGE = "com.brotherhoods.app.CHAT_HEAD_UPDATE_BADGE";
    public static final String ACTION_CLOSE = "com.brotherhoods.app.CHAT_HEAD_CLOSE";
    public static final String EXTRA_UNREAD_COUNT = "unreadCount";
    public static final String EXTRA_OPEN_TAB = "openTab";

    private static final String CHANNEL_ID = "brotherhoods_chat_head";
    private static final int NOTIFICATION_ID = 4107;
    private static final String PREFS_NAME = "bh_chat_head_prefs";
    private static final String KEY_SIDE_LEFT = "side_left";
    private static final String KEY_Y_RATIO = "y_ratio";

    private static final int COLOR_EMERALD = Color.parseColor("#064E3B");
    private static final int COLOR_GOLD = Color.parseColor("#D4AF37");
    private static final int COLOR_BADGE_RED = Color.parseColor("#DC2626");

    private static volatile boolean running = false;

    private WindowManager windowManager;
    private FrameLayout bubbleRoot;
    private WindowManager.LayoutParams bubbleParams;
    private TextView badgeView;

    private FrameLayout closeZoneView;
    private View closeCircleView;
    private WindowManager.LayoutParams closeZoneParams;
    private boolean closeZoneAttached = false;
    private boolean overCloseZone = false;

    private ValueAnimator snapAnimator;
    private int unreadCount = 0;
    private int bubbleSizePx;
    private int closeSizePx;
    private int edgeMarginPx;
    private int touchSlop;

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        bubbleSizePx = dp(58);
        closeSizePx = dp(56);
        edgeMarginPx = dp(10);
        touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_SHOW;

        if (ACTION_CLOSE.equals(action)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_UNREAD_COUNT)) {
            unreadCount = Math.max(0, intent.getIntExtra(EXTRA_UNREAD_COUNT, 0));
        }

        startForegroundCompat();
        ensureBubbleView();
        updateBadgeText();

        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // Keep the floating Chat Head bubble alive when the user swipes the app from recents.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Settings.canDrawOverlays(this)) {
            startForegroundCompat();
            ensureBubbleView();
            updateBadgeText();
        } else {
            stopSelf();
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        running = false;
        cancelSnapAnimator();
        removeCloseZone();
        removeBubbleView();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat() {
        Notification notification = buildNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager == null) return;
            NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        "Chat Head Bubble",
                        NotificationManager.IMPORTANCE_LOW
                );
                channel.setDescription("Keeps the Brotherhood'S Group Chat bubble ready over other apps.");
                channel.setShowBadge(false);
                channel.enableLights(false);
                channel.enableVibration(false);
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        int immutableFlag = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0;

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(EXTRA_OPEN_TAB, "group");
        PendingIntent openPendingIntent = PendingIntent.getActivity(
                this,
                101,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag
        );

        Intent closeIntent = new Intent(this, ChatHeadService.class);
        closeIntent.setAction(ACTION_CLOSE);
        PendingIntent closePendingIntent = PendingIntent.getService(
                this,
                102,
                closeIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | immutableFlag
        );

        String contentText = unreadCount > 0
                ? unreadCount + " unread message" + (unreadCount == 1 ? "" : "s") + " • Tap to open Group Chat"
                : "Tap to jump back to Group Chat";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("Brotherhood'S Chat Head")
                .setContentText(contentText)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setOngoing(true)
                .setSilent(true)
                .setColor(COLOR_EMERALD)
                .setContentIntent(openPendingIntent)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Close", closePendingIntent)
                .build();
    }

    private void refreshNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    private void ensureBubbleView() {
        if (bubbleRoot != null || windowManager == null) return;

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;
        int screenH = dm.heightPixels;

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean sideLeft = prefs.getBoolean(KEY_SIDE_LEFT, false);
        float yRatio = prefs.getFloat(KEY_Y_RATIO, 0.34f);

        int initialX = sideLeft ? edgeMarginPx : Math.max(edgeMarginPx, screenW - bubbleSizePx - edgeMarginPx);
        int minY = dp(52);
        int maxY = Math.max(minY + dp(40), screenH - bubbleSizePx - dp(96));
        int initialY = clamp(Math.round(yRatio * screenH), minY, maxY);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        bubbleParams = new WindowManager.LayoutParams(
                bubbleSizePx + dp(10),
                bubbleSizePx + dp(10),
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
        );
        bubbleParams.gravity = Gravity.TOP | Gravity.START;
        bubbleParams.x = initialX;
        bubbleParams.y = initialY;

        bubbleRoot = new FrameLayout(this);
        bubbleRoot.setClipChildren(false);
        bubbleRoot.setClipToPadding(false);

        FrameLayout circle = new FrameLayout(this);
        GradientDrawable ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(COLOR_EMERALD);
        ringBg.setStroke(dp(3), COLOR_GOLD);
        circle.setBackground(ringBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            circle.setElevation(dp(8));
        }

        int pad = dp(6);
        circle.setPadding(pad, pad, pad, pad);

        try {
            Drawable appIcon = getPackageManager().getApplicationIcon(getPackageName());
            ImageView iconView = new ImageView(this);
            iconView.setImageDrawable(appIcon);
            iconView.setScaleType(ImageView.ScaleType.FIT_CENTER);
            FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
            );
            circle.addView(iconView, iconLp);
        } catch (Exception ex) {
            TextView fallback = new TextView(this);
            fallback.setText("B");
            fallback.setTextColor(COLOR_GOLD);
            fallback.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
            fallback.setTypeface(Typeface.DEFAULT_BOLD);
            fallback.setGravity(Gravity.CENTER);
            circle.addView(fallback, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT
            ));
        }

        FrameLayout.LayoutParams circleLp = new FrameLayout.LayoutParams(
                bubbleSizePx,
                bubbleSizePx,
                Gravity.BOTTOM | Gravity.START
        );
        bubbleRoot.addView(circle, circleLp);

        badgeView = new TextView(this);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setShape(GradientDrawable.OVAL);
        badgeBg.setColor(COLOR_BADGE_RED);
        badgeBg.setStroke(dp(2), Color.WHITE);
        badgeView.setBackground(badgeBg);
        badgeView.setTextColor(Color.WHITE);
        badgeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        badgeView.setTypeface(Typeface.DEFAULT_BOLD);
        badgeView.setGravity(Gravity.CENTER);
        badgeView.setMinWidth(dp(22));
        badgeView.setMinHeight(dp(22));
        badgeView.setPadding(dp(4), 0, dp(4), 0);
        badgeView.setVisibility(View.GONE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            badgeView.setElevation(dp(10));
        }

        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                dp(22),
                Gravity.TOP | Gravity.END
        );
        bubbleRoot.addView(badgeView, badgeLp);

        attachTouchHandler(bubbleRoot);

        try {
            windowManager.addView(bubbleRoot, bubbleParams);
        } catch (Exception ignored) {
            bubbleRoot = null;
            stopSelf();
        }
    }

    private void attachTouchHandler(View view) {
        view.setOnTouchListener(new View.OnTouchListener() {
            private float downRawX;
            private float downRawY;
            private int startX;
            private int startY;
            private boolean dragging;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (bubbleParams == null || windowManager == null) return false;
                DisplayMetrics dm = getResources().getDisplayMetrics();
                int screenW = dm.widthPixels;
                int screenH = dm.heightPixels;

                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        cancelSnapAnimator();
                        downRawX = event.getRawX();
                        downRawY = event.getRawY();
                        startX = bubbleParams.x;
                        startY = bubbleParams.y;
                        dragging = false;
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downRawX;
                        float dy = event.getRawY() - downRawY;
                        if (!dragging && Math.hypot(dx, dy) > touchSlop) {
                            dragging = true;
                            showCloseZone();
                        }
                        if (dragging) {
                            int nextX = Math.round(startX + dx);
                            int nextY = clamp(Math.round(startY + dy), dp(24), screenH - bubbleSizePx - dp(12));
                            bubbleParams.x = nextX;
                            bubbleParams.y = nextY;
                            try {
                                windowManager.updateViewLayout(bubbleRoot, bubbleParams);
                            } catch (Exception ignored) {
                            }

                            float bubbleCenterX = nextX + (bubbleSizePx / 2f);
                            float bubbleCenterY = nextY + (bubbleSizePx / 2f);
                            float closeCenterX = screenW / 2f;
                            float closeCenterY = screenH - dp(68);
                            boolean inside = Math.hypot(bubbleCenterX - closeCenterX, bubbleCenterY - closeCenterY) < dp(68);
                            updateCloseZoneHighlight(inside);
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        if (!dragging) {
                            openGroupChat();
                            return true;
                        }

                        boolean shouldClose = overCloseZone;
                        removeCloseZone();
                        if (shouldClose) {
                            stopSelf();
                            return true;
                        }

                        boolean snapLeft = (bubbleParams.x + bubbleSizePx / 2f) < (screenW / 2f);
                        int targetX = snapLeft ? edgeMarginPx : Math.max(edgeMarginPx, screenW - bubbleSizePx - edgeMarginPx);
                        int minY = dp(52);
                        int maxY = Math.max(minY + dp(40), screenH - bubbleSizePx - dp(96));
                        bubbleParams.y = clamp(bubbleParams.y, minY, maxY);

                        savePosition(snapLeft, bubbleParams.y / (float) Math.max(1, screenH));
                        animateSnapToEdge(bubbleParams.x, targetX);
                        return true;

                    default:
                        return false;
                }
            }
        });
    }

    private void animateSnapToEdge(int fromX, int toX) {
        cancelSnapAnimator();
        snapAnimator = ValueAnimator.ofInt(fromX, toX);
        snapAnimator.setDuration(220);
        snapAnimator.setInterpolator(new DecelerateInterpolator());
        snapAnimator.addUpdateListener(anim -> {
            if (bubbleRoot == null || bubbleParams == null || windowManager == null) return;
            bubbleParams.x = (int) anim.getAnimatedValue();
            try {
                windowManager.updateViewLayout(bubbleRoot, bubbleParams);
            } catch (Exception ignored) {
            }
        });
        snapAnimator.start();
    }

    private void cancelSnapAnimator() {
        if (snapAnimator != null) {
            snapAnimator.cancel();
            snapAnimator = null;
        }
    }

    private void showCloseZone() {
        if (closeZoneAttached || windowManager == null) return;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

        closeZoneParams = new WindowManager.LayoutParams(
                closeSizePx + dp(16),
                closeSizePx + dp(16),
                overlayType,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
        );
        closeZoneParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        closeZoneParams.y = dp(40);

        closeZoneView = new FrameLayout(this);
        FrameLayout circle = new FrameLayout(this);
        circle.setBackground(makeCloseDrawable(false));

        TextView xLabel = new TextView(this);
        xLabel.setText("×");
        xLabel.setTextColor(Color.WHITE);
        xLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        xLabel.setTypeface(Typeface.DEFAULT_BOLD);
        xLabel.setGravity(Gravity.CENTER);
        circle.addView(xLabel, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        closeCircleView = circle;
        closeZoneView.addView(circle, new FrameLayout.LayoutParams(
                closeSizePx,
                closeSizePx,
                Gravity.CENTER
        ));

        try {
            windowManager.addView(closeZoneView, closeZoneParams);
            closeZoneAttached = true;
            overCloseZone = false;
        } catch (Exception ignored) {
            closeZoneView = null;
            closeCircleView = null;
            closeZoneAttached = false;
        }
    }

    private void updateCloseZoneHighlight(boolean active) {
        if (active == overCloseZone || closeCircleView == null) return;
        overCloseZone = active;
        closeCircleView.setBackground(makeCloseDrawable(active));
        float scale = active ? 1.15f : 1.0f;
        closeCircleView.animate().scaleX(scale).scaleY(scale).setDuration(120).start();
    }

    private GradientDrawable makeCloseDrawable(boolean active) {
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(active ? COLOR_BADGE_RED : Color.parseColor("#CC111827"));
        bg.setStroke(dp(2), active ? Color.parseColor("#FCA5A5") : Color.parseColor("#AAFFFFFF"));
        return bg;
    }

    private void removeCloseZone() {
        if (closeZoneAttached && closeZoneView != null && windowManager != null) {
            try {
                windowManager.removeView(closeZoneView);
            } catch (Exception ignored) {
            }
        }
        closeZoneView = null;
        closeCircleView = null;
        closeZoneAttached = false;
        overCloseZone = false;
    }

    private void removeBubbleView() {
        if (bubbleRoot != null && windowManager != null) {
            try {
                windowManager.removeView(bubbleRoot);
            } catch (Exception ignored) {
            }
        }
        bubbleRoot = null;
        badgeView = null;
        bubbleParams = null;
    }

    private void updateBadgeText() {
        if (badgeView == null) return;
        if (unreadCount <= 0) {
            badgeView.setVisibility(View.GONE);
        } else {
            badgeView.setText(unreadCount > 99 ? "99+" : String.valueOf(unreadCount));
            badgeView.setVisibility(View.VISIBLE);
        }
        refreshNotification();
    }

    private void openGroupChat() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(EXTRA_OPEN_TAB, "group");
        startActivity(intent);
        stopSelf();
    }

    private void savePosition(boolean sideLeft, float yRatio) {
        float clamped = Math.max(0.12f, Math.min(0.78f, yRatio));
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_SIDE_LEFT, sideLeft)
                .putFloat(KEY_Y_RATIO, clamped)
                .apply();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }

    private int clamp(int val, int min, int max) {
        return Math.max(min, Math.min(max, val));
    }
}
