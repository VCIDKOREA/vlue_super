package kr.vlue.calloverlay.quick

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import kr.vlue.calloverlay.LetteringAuthGate
import kr.vlue.calloverlay.LetteringPrefs
import kr.vlue.calloverlay.MainActivity
import kr.vlue.calloverlay.R

/**
 * 플로팅 퀵바 + 통화모니터가 공유하는 단일 상태 알림.
 * 접힘: 기능 버튼 / 펼침(▽): 레터링 멘트.
 */
object VlueQuickStatusNotification {
    const val CHANNEL_ID = "vlue_quick_status"
    const val NOTIF_ID = 4110
    /** 구 모니터 전용 알림 — 업그레이드 후 잔상 제거 */
    const val LEGACY_MONITOR_NOTIF_ID = 41002

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "VLUÉ 빠른 실행",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "홈·DCC·가족위치·안심패치 바로가기 및 레터링 상태"
            setShowBadge(false)
        }
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
            .createNotificationChannel(channel)
    }

    fun cancelLegacyMonitor(context: Context) {
        try {
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
                .cancel(LEGACY_MONITOR_NOTIF_ID)
        } catch (_: Exception) {
        }
    }

    fun statusLines(context: Context): Pair<String, String> {
        val letteringOn = LetteringPrefs.isLetteringEnabled(context) &&
            LetteringAuthGate.canRunCallOverlay(context)
        val overlayOk =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
        return when {
            !overlayOk ->
                "표시 권한 필요" to "다른 앱 위 표시 권한을 허용해 주세요"
            letteringOn ->
                "VLUÉ 레터링 통화 감지 중" to "수신·발신 시 쇼케이스를 표시합니다"
            else ->
                "VLUÉ 빠른 실행" to "레터링을 켜면 수신·발신 시 쇼케이스를 표시합니다"
        }
    }

    fun build(context: Context): Notification {
        ensureChannel(context)
        cancelLegacyMonitor(context)
        val app = context.applicationContext
        val (title, detail) = statusLines(app)

        val openApp = PendingIntent.getActivity(
            app, 10,
            Intent(app, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        fun actionPi(req: Int, action: String): PendingIntent {
            val i = Intent(app, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(VlueQuickBubbleOverlay.EXTRA_QUICK_ACTION, action)
                putExtra("vlue_open_from_notification", true)
            }
            return PendingIntent.getActivity(
                app, req, i,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        }

        val stopPi = PendingIntent.getService(
            app, 20,
            Intent(app, VlueQuickBubbleService::class.java).setAction(VlueQuickBubbleService.ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        fun bindActions(remote: RemoteViews) {
            remote.setOnClickPendingIntent(R.id.quick_home, actionPi(11, VlueQuickBubbleOverlay.ACTION_HOME))
            remote.setOnClickPendingIntent(R.id.quick_dcc, actionPi(12, VlueQuickBubbleOverlay.ACTION_DCC))
            remote.setOnClickPendingIntent(R.id.quick_family, actionPi(13, VlueQuickBubbleOverlay.ACTION_FAMILY))
            remote.setOnClickPendingIntent(R.id.quick_patch, actionPi(14, VlueQuickBubbleOverlay.ACTION_PATCH))
            remote.setOnClickPendingIntent(R.id.quick_exit, stopPi)
        }

        val collapsed = RemoteViews(app.packageName, R.layout.notification_vlue_quick)
        bindActions(collapsed)

        val expanded = RemoteViews(app.packageName, R.layout.notification_vlue_quick_expanded)
        bindActions(expanded)
        expanded.setTextViewText(R.id.quick_status_title, title)
        expanded.setTextViewText(R.id.quick_status_detail, detail)

        return NotificationCompat.Builder(app, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(detail)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(collapsed)
            .setCustomBigContentView(expanded)
            .build()
    }
}
