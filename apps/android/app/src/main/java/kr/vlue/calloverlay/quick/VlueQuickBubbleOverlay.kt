package kr.vlue.calloverlay.quick

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kr.vlue.calloverlay.MainActivity

/**
 * XRecorder 형 바탕화면 플로팅 버블.
 * 접힘: 원형 버블 / 펼침: 홈·DCC·가족위치·투데이페치 4액션.
 * 버블이 사라지면 백그라운드 서비스가 죽은 것으로 사용자가 인지할 수 있다.
 */
object VlueQuickBubbleOverlay {
    const val ACTION_HOME = "home"
    const val ACTION_DCC = "dcc"
    const val ACTION_FAMILY = "family"
    const val ACTION_TODAY = "today_fetch"
    const val EXTRA_QUICK_ACTION = "vlue_quick_action"

    private var windowManager: WindowManager? = null
    @Volatile
    private var root: FrameLayout? = null
    private var params: WindowManager.LayoutParams? = null
    private var bubbleView: View? = null
    private var menuView: LinearLayout? = null
    @Volatile
    private var expanded = false

    private var touchSlop = 12
    private var downX = 0f
    private var downY = 0f
    private var startX = 0
    private var startY = 0
    private var moved = false

    fun isAttached(): Boolean = root != null

    fun show(context: Context) {
        val app = context.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(app)) return
        app.mainExecutorOrHandler().execute { ensureAttached(app) }
    }

    fun hide(context: Context) {
        context.applicationContext.mainExecutorOrHandler().execute {
            detach(context.applicationContext)
        }
    }

    fun collapse(context: Context) {
        context.applicationContext.mainExecutorOrHandler().execute {
            setExpanded(false)
        }
    }

    private fun ensureAttached(app: Context) {
        if (root != null) return
        val wm = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
        windowManager = wm
        touchSlop = TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, 8f, app.resources.displayMetrics
        ).toInt()

        val container = FrameLayout(app)
        val bubble = buildBubble(app)
        val menu = buildMenu(app)
        menu.visibility = View.GONE
        container.addView(bubble)
        container.addView(menu)
        bubbleView = bubble
        menuView = menu

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT
        )
        lp.gravity = Gravity.TOP or Gravity.START
        val dm = app.resources.displayMetrics
        lp.x = dm.widthPixels - dp(app, 72)
        lp.y = (dm.heightPixels * 0.55f).toInt()
        params = lp
        try {
            wm.addView(container, lp)
            root = container
            bindDrag(app, bubble)
        } catch (_: Exception) {
            root = null
            bubbleView = null
            menuView = null
        }
    }

    private fun detach(app: Context) {
        val c = root ?: return
        try {
            windowManager?.removeViewImmediate(c)
        } catch (_: Exception) {
        }
        root = null
        bubbleView = null
        menuView = null
        params = null
        expanded = false
        windowManager = null
    }

    private fun buildBubble(app: Context): TextView {
        val v = TextView(app)
        val size = dp(app, 52)
        val lp = FrameLayout.LayoutParams(size, size)
        v.layoutParams = lp
        v.gravity = Gravity.CENTER
        v.text = "V"
        v.setTextColor(Color.WHITE)
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        v.typeface = android.graphics.Typeface.DEFAULT_BOLD
        v.background = circle(0xFF0D9488.toInt())
        v.elevation = dp(app, 6).toFloat()
        return v
    }

    private fun buildMenu(app: Context): LinearLayout {
        val wrap = LinearLayout(app)
        wrap.orientation = LinearLayout.VERTICAL
        wrap.layoutParams = FrameLayout.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT
        ).apply {
            topMargin = dp(app, 58)
            marginEnd = dp(app, 4)
            gravity = Gravity.END
        }
        wrap.setPadding(dp(app, 6), dp(app, 6), dp(app, 6), dp(app, 6))
        val bg = GradientDrawable()
        bg.cornerRadius = dp(app, 16).toFloat()
        bg.setColor(0xF2FFFFFF.toInt())
        wrap.background = bg
        wrap.elevation = dp(app, 8).toFloat()

        listOf(
            Triple(ACTION_HOME, "홈", 0xFF0D9488.toInt()),
            Triple(ACTION_DCC, "DCC", 0xFF1D4ED8.toInt()),
            Triple(ACTION_FAMILY, "가족위치", 0xFF059669.toInt()),
            Triple(ACTION_TODAY, "투데이페치", 0xFFEA580C.toInt())
        ).forEach { (action, label, color) ->
            wrap.addView(buildActionRow(app, action, label, color))
        }

        val close = TextView(app)
        close.text = "접기"
        close.setTextColor(0xFF64748B.toInt())
        close.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
        close.gravity = Gravity.CENTER
        close.setPadding(0, dp(app, 6), 0, dp(app, 2))
        close.setOnClickListener { setExpanded(false) }
        wrap.addView(close)
        return wrap
    }

    private fun buildActionRow(app: Context, action: String, label: String, color: Int): LinearLayout {
        val row = LinearLayout(app)
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL
        row.setPadding(dp(app, 8), dp(app, 6), dp(app, 10), dp(app, 6))
        val icon = TextView(app)
        val s = dp(app, 36)
        icon.layoutParams = LinearLayout.LayoutParams(s, s)
        icon.gravity = Gravity.CENTER
        icon.text = when (action) {
            ACTION_HOME -> "⌂"
            ACTION_DCC -> "名"
            ACTION_FAMILY -> "家"
            else -> "日"
        }
        icon.setTextColor(Color.WHITE)
        icon.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        icon.background = circle(color)
        val tv = TextView(app)
        tv.text = label
        tv.setTextColor(0xFF0F172A.toInt())
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        tv.setPadding(dp(app, 10), 0, 0, 0)
        tv.typeface = android.graphics.Typeface.DEFAULT_BOLD
        row.addView(icon)
        row.addView(tv)
        row.setOnClickListener {
            setExpanded(false)
            launchQuickAction(app, action)
        }
        return row
    }

    private fun bindDrag(app: Context, bubble: View) {
        bubble.setOnTouchListener { _, ev ->
            val lp = params ?: return@setOnTouchListener false
            when (ev.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = ev.rawX
                    downY = ev.rawY
                    startX = lp.x
                    startY = lp.y
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - downX).toInt()
                    val dy = (ev.rawY - downY).toInt()
                    if (kotlin.math.abs(dx) > touchSlop || kotlin.math.abs(dy) > touchSlop) {
                        moved = true
                        if (expanded) setExpanded(false)
                    }
                    lp.x = startX + dx
                    lp.y = (startY + dy).coerceAtLeast(0)
                    try {
                        windowManager?.updateViewLayout(root, lp)
                    } catch (_: Exception) {
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (!moved) setExpanded(!expanded)
                    else snapToEdge(app)
                    true
                }
                else -> false
            }
        }
    }

    private fun snapToEdge(app: Context) {
        val lp = params ?: return
        val dm = app.resources.displayMetrics
        lp.x = if (lp.x + dp(app, 26) < dm.widthPixels / 2) dp(app, 8) else dm.widthPixels - dp(app, 60)
        try {
            windowManager?.updateViewLayout(root, lp)
        } catch (_: Exception) {
        }
    }

    private fun setExpanded(on: Boolean) {
        expanded = on
        menuView?.visibility = if (on) View.VISIBLE else View.GONE
    }

    private fun launchQuickAction(app: Context, action: String) {
        val intent = Intent(app, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            putExtra(EXTRA_QUICK_ACTION, action)
            putExtra("vlue_open_from_notification", true)
        }
        try {
            app.startActivity(intent)
        } catch (_: Exception) {
        }
    }

    private fun circle(color: Int): GradientDrawable {
        val d = GradientDrawable()
        d.shape = GradientDrawable.OVAL
        d.setColor(color)
        return d
    }

    private fun dp(ctx: Context, v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), ctx.resources.displayMetrics).toInt()

    private fun Context.mainExecutorOrHandler() =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) mainExecutor
        else java.util.concurrent.Executor { r -> android.os.Handler(mainLooper).post(r) }
}
