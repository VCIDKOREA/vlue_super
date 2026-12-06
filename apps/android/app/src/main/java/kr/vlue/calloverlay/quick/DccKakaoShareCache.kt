package kr.vlue.calloverlay.quick

import android.content.Context
import org.json.JSONObject

/** 웹 prepareKakaoBizcardShare 결과를 네이티브 카톡 공유용으로 캐시 */
object DccKakaoShareCache {
    private const val PREFS = "vlue_dcc_kakao_share"
    private const val KEY_PAYLOAD = "feed_payload_json"
    private const val KEY_UPDATED_AT = "updated_at"

    data class FeedPayload(
        val title: String,
        val description: String,
        val imageUrl: String,
        val viewUrl: String,
        val createUrl: String
    )

    fun saveFromWebPrepared(context: Context, preparedJson: String): Boolean {
        return try {
            val root = JSONObject(preparedJson)
            if (!root.optBoolean("ok", false)) return false
            val payload = root.optJSONObject("payload") ?: return false
            val content = payload.optJSONObject("content") ?: return false
            val link = content.optJSONObject("link")
            val viewUrl = link?.optString("mobileWebUrl")
                ?.takeIf { it.isNotBlank() }
                ?: link?.optString("webUrl")?.takeIf { it.isNotBlank() }
                ?: root.optString("viewUrl").orEmpty()
            if (viewUrl.isBlank()) return false
            val imageUrl = content.optString("imageUrl").orEmpty()
            if (!imageUrl.startsWith("https://", ignoreCase = true)) return false
            val title = content.optString("title").ifBlank { "VLUÉ" }
            val description = content.optString("description").orEmpty()
            var createUrl = "https://www.vlue.kr/"
            val buttons = payload.optJSONArray("buttons")
            if (buttons != null) {
                for (i in 0 until buttons.length()) {
                    val b = buttons.optJSONObject(i) ?: continue
                    if (b.optString("title").contains("만들기")) {
                        val bl = b.optJSONObject("link")
                        createUrl = bl?.optString("mobileWebUrl")
                            ?.takeIf { it.isNotBlank() }
                            ?: bl?.optString("webUrl")?.takeIf { it.isNotBlank() }
                            ?: createUrl
                    }
                }
            }
            val store = JSONObject()
                .put("title", title)
                .put("description", description)
                .put("imageUrl", imageUrl)
                .put("viewUrl", viewUrl)
                .put("createUrl", createUrl)
            context.applicationContext
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_PAYLOAD, store.toString())
                .putLong(KEY_UPDATED_AT, System.currentTimeMillis())
                .apply()
            true
        } catch (_: Exception) {
            false
        }
    }

    fun read(context: Context): FeedPayload? {
        return try {
            val raw = context.applicationContext
                .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_PAYLOAD, null)
                ?.trim()
                .orEmpty()
            if (raw.isEmpty()) return null
            val o = JSONObject(raw)
            val imageUrl = o.optString("imageUrl")
            val viewUrl = o.optString("viewUrl")
            if (!imageUrl.startsWith("https://") || viewUrl.isBlank()) return null
            FeedPayload(
                title = o.optString("title").ifBlank { "VLUÉ" },
                description = o.optString("description").orEmpty(),
                imageUrl = imageUrl,
                viewUrl = viewUrl,
                createUrl = o.optString("createUrl").ifBlank { "https://www.vlue.kr/" }
            )
        } catch (_: Exception) {
            null
        }
    }

    fun hasFreshCache(context: Context, maxAgeMs: Long = 7L * 24 * 60 * 60 * 1000): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val at = prefs.getLong(KEY_UPDATED_AT, 0L)
        if (at <= 0L || System.currentTimeMillis() - at > maxAgeMs) return false
        return read(context) != null
    }
}
