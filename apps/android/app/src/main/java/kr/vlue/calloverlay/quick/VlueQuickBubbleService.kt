package kr.vlue.calloverlay.quick

import android.app.NotificationManager
import android.app.Service
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import kr.vlue.calloverlay.LetteringAuthGate
import kr.vlue.calloverlay.LetteringCallMonitorService
import kr.vlue.calloverlay.VlueForegroundHelper

/**
 * XRecorder 형 상시 플로팅 + 상태알림바 FGS.
 * 통화 모니터와 동일 알림 ID를 공유해 알림함에 한 줄만 표시한다.
 */
class VlueQuickBubbleService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var foregroundOk = false
    private var configCallbacks: ComponentCallbacks2? = null

    private val reattach = object : Runnable {
        override fun run() {
            if (!running) return
            if (!VlueQuickFloatingPrefs.isEnabled(this@VlueQuickBubbleService)) {
                VlueQuickBubbleOverlay.hide(this@VlueQuickBubbleService)
                handler.postDelayed(this, 4_000L)
                return
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                Settings.canDrawOverlays(this@VlueQuickBubbleService)
            ) {
                if (!VlueQuickBubbleOverlay.isAttached()) {
                    VlueQuickBubbleOverlay.show(this@VlueQuickBubbleService)
                }
            }
            refreshNotification()
            handler.postDelayed(this, 4_000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        running = true
        VlueQuickStatusNotification.ensureChannel(this)
        foregroundOk = VlueForegroundHelper.start(
            this,
            VlueQuickStatusNotification.NOTIF_ID,
            VlueQuickStatusNotification.build(this)
        )
        if (!foregroundOk) {
            stopSelf()
            return
        }
        registerConfigCallbacks()
        if (VlueQuickFloatingPrefs.isEnabled(this) &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
            Settings.canDrawOverlays(this)
        ) {
            VlueQuickBubbleOverlay.show(this)
        }
        handler.post(reattach)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                VlueQuickFloatingPrefs.setEnabled(this, false)
                running = false
                handler.removeCallbacks(reattach)
                VlueQuickBubbleOverlay.hide(this)
                /* 모니터가 같은 알림 ID를 쓰면 REMOVE 시 통화감지 FGS 알림까지 사라짐 */
                if (LetteringCallMonitorService.isRunning()) {
                    stopForeground(STOP_FOREGROUND_DETACH)
                    try {
                        val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
                        nm.notify(
                            VlueQuickStatusNotification.NOTIF_ID,
                            VlueQuickStatusNotification.build(this)
                        )
                    } catch (_: Exception) {
                    }
                } else {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                }
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_REFRESH -> refreshNotification()
            else -> {
                if (!foregroundOk) {
                    foregroundOk = VlueForegroundHelper.start(
                        this,
                        VlueQuickStatusNotification.NOTIF_ID,
                        VlueQuickStatusNotification.build(this)
                    )
                }
                if (VlueQuickFloatingPrefs.isEnabled(this) &&
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                    Settings.canDrawOverlays(this)
                ) {
                    VlueQuickBubbleOverlay.show(this)
                }
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(reattach)
        unregisterConfigCallbacks()
        VlueQuickBubbleOverlay.hide(this)
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        if (VlueQuickFloatingPrefs.isEnabled(this)) {
            VlueQuickBubbleOverlay.relayoutAfterDisplayChange(this)
        }
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (running && VlueQuickFloatingPrefs.isEnabled(this)) {
            val restart = Intent(this, VlueQuickBubbleService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    startForegroundService(restart)
                } else {
                    startService(restart)
                }
            } catch (_: Exception) {
            }
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun registerConfigCallbacks() {
        unregisterConfigCallbacks()
        val cb = object : ComponentCallbacks2 {
            override fun onConfigurationChanged(newConfig: Configuration) {
                if (VlueQuickFloatingPrefs.isEnabled(this@VlueQuickBubbleService)) {
                    VlueQuickBubbleOverlay.relayoutAfterDisplayChange(this@VlueQuickBubbleService)
                }
            }

            override fun onLowMemory() {}
            override fun onTrimMemory(level: Int) {}
        }
        configCallbacks = cb
        applicationContext.registerComponentCallbacks(cb)
    }

    private fun unregisterConfigCallbacks() {
        val cb = configCallbacks ?: return
        try {
            applicationContext.unregisterComponentCallbacks(cb)
        } catch (_: Exception) {
        }
        configCallbacks = null
    }

    private fun refreshNotification() {
        if (!foregroundOk) return
        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(VlueQuickStatusNotification.NOTIF_ID, VlueQuickStatusNotification.build(this))
        } catch (_: Exception) {
        }
    }

    companion object {
        const val CHANNEL_ID = VlueQuickStatusNotification.CHANNEL_ID
        const val NOTIF_ID = VlueQuickStatusNotification.NOTIF_ID
        const val ACTION_STOP = "kr.vlue.calloverlay.quick.STOP"
        const val ACTION_REFRESH = "kr.vlue.calloverlay.quick.REFRESH"

        @Volatile
        private var running = false

        fun isRunning(): Boolean = running

        fun start(context: Context) {
            val app = context.applicationContext
            if (!VlueQuickFloatingPrefs.isEnabled(app)) return
            val i = Intent(app, VlueQuickBubbleService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    app.startForegroundService(i)
                } else {
                    app.startService(i)
                }
            } catch (_: Exception) {
            }
        }

        fun stop(context: Context) {
            val app = context.applicationContext
            try {
                app.startService(Intent(app, VlueQuickBubbleService::class.java).setAction(ACTION_STOP))
            } catch (_: Exception) {
                try {
                    app.stopService(Intent(app, VlueQuickBubbleService::class.java))
                } catch (_: Exception) {
                }
            }
        }

        fun setEnabled(context: Context, enabled: Boolean) {
            val app = context.applicationContext
            VlueQuickFloatingPrefs.setEnabled(app, enabled)
            if (enabled) {
                if (LetteringAuthGate.canRunCallOverlay(app)) {
                    start(app)
                }
            } else {
                stop(app)
            }
        }

        fun syncWithSession(context: Context) {
            if (!LetteringAuthGate.canRunCallOverlay(context)) return
            if (VlueQuickFloatingPrefs.isEnabled(context)) {
                start(context)
            }
        }
    }
}
