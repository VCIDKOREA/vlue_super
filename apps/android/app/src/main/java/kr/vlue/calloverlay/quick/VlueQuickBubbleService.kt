package kr.vlue.calloverlay.quick

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import kr.vlue.calloverlay.LetteringAuthGate
import kr.vlue.calloverlay.LetteringPrefs
import kr.vlue.calloverlay.MainActivity
import kr.vlue.calloverlay.R
import kr.vlue.calloverlay.VlueForegroundHelper

/**
 * XRecorder 형 상시 플로팅 + 상태알림바 FGS.
 * 알림/버블이 사라지면 백그라운드 종료로 인지할 수 있다.
 */
class VlueQuickBubbleService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var foregroundOk = false

    private val reattach = object : Runnable {
        override fun run() {
            if (!running) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Settings.canDrawOverlays(this@VlueQuickBubbleService)) {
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
        ensureChannel()
        foregroundOk = VlueForegroundHelper.start(this, NOTIF_ID, buildNotification())
        if (!foregroundOk) {
            stopSelf()
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Settings.canDrawOverlays(this)) {
            VlueQuickBubbleOverlay.show(this)
        }
        handler.post(reattach)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                running = false
                handler.removeCallbacks(reattach)
                VlueQuickBubbleOverlay.hide(this)
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_REFRESH -> refreshNotification()
            else -> {
                if (!foregroundOk) {
                    foregroundOk = VlueForegroundHelper.start(this, NOTIF_ID, buildNotification())
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Settings.canDrawOverlays(this)) {
                    VlueQuickBubbleOverlay.show(this)
                }
            }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(reattach)
        VlueQuickBubbleOverlay.hide(this)
        super.onDestroy()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        /* 프로세스 유지 시도 — 사용자가 버블 유무로 생존 여부를 본다 */
        if (running) {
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

    private fun refreshNotification() {
        if (!foregroundOk) return
        try {
            val nm = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID, buildNotification())
        } catch (_: Exception) {
        }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "VLUÉ 빠른 실행",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "홈·DCC·가족위치·투데이페치 바로가기 및 백그라운드 유지"
            setShowBadge(false)
        }
        (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
            .createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val letteringOn = LetteringPrefs.isLetteringEnabled(this) &&
            LetteringAuthGate.canRunCallOverlay(this)
        val overlayOk = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
        val status = when {
            !overlayOk -> "다른 앱 위 표시 권한 필요"
            letteringOn -> "보호·레터링 동작 중"
            else -> "빠른 실행 대기"
        }

        val openApp = PendingIntent.getActivity(
            this, 10,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        fun actionPi(req: Int, action: String): PendingIntent {
            val i = Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(VlueQuickBubbleOverlay.EXTRA_QUICK_ACTION, action)
                putExtra("vlue_open_from_notification", true)
            }
            return PendingIntent.getActivity(
                this, req, i,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("VLUÉ")
            .setContentText(status)
            .setSubText("홈 · DCC · 가족위치 · 투데이페치")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .addAction(0, "홈", actionPi(11, VlueQuickBubbleOverlay.ACTION_HOME))
            .addAction(0, "DCC", actionPi(12, VlueQuickBubbleOverlay.ACTION_DCC))
            .addAction(0, "가족위치", actionPi(13, VlueQuickBubbleOverlay.ACTION_FAMILY))
            .addAction(0, "투데이페치", actionPi(14, VlueQuickBubbleOverlay.ACTION_TODAY))
            .build()
    }

    companion object {
        const val CHANNEL_ID = "vlue_quick_status"
        const val NOTIF_ID = 4110
        const val ACTION_STOP = "kr.vlue.calloverlay.quick.STOP"
        const val ACTION_REFRESH = "kr.vlue.calloverlay.quick.REFRESH"

        @Volatile
        private var running = false

        fun isRunning(): Boolean = running

        fun start(context: Context) {
            val app = context.applicationContext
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

        fun syncWithSession(context: Context) {
            if (LetteringAuthGate.canRunCallOverlay(context)) {
                start(context)
            }
        }
    }
}
