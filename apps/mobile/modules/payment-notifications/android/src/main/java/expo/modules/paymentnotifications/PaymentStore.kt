package expo.modules.paymentnotifications

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * 앱 전용 저장 공간(SharedPreferences)에 둔다.
 * - allowed: 사용자가 '결제 알림으로 읽기'를 켠 앱 패키지
 * - candidates: 결제처럼 보이는 알림을 보낸 앱 (패키지·이름·횟수만, 알림 내용은 저장하지 않음)
 * - queue: 앱이 꺼져 있을 때 받은 결제 알림 (앱이 켜지면 drain()으로 가져가고 바로 지운다, 최대 200건)
 */
object PaymentStore {
  private const val PREFS = "travel_one_payment_notifications"
  private const val MAX_QUEUE = 200

  private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun allowed(ctx: Context): Set<String> = prefs(ctx).getStringSet("allowed", emptySet()) ?: emptySet()

  fun setAllowed(ctx: Context, packages: List<String>) {
    prefs(ctx).edit().putStringSet("allowed", packages.toSet()).apply()
  }

  @Synchronized
  fun addCandidate(ctx: Context, pkg: String, label: String) {
    val p = prefs(ctx)
    val obj = JSONObject(p.getString("candidates", "{}") ?: "{}")
    val cur = obj.optJSONObject(pkg) ?: JSONObject().put("label", label).put("count", 0)
    cur.put("count", cur.optInt("count") + 1).put("lastSeen", System.currentTimeMillis()).put("label", label)
    obj.put(pkg, cur)
    p.edit().putString("candidates", obj.toString()).apply()
  }

  fun candidates(ctx: Context): List<Map<String, Any>> {
    val obj = JSONObject(prefs(ctx).getString("candidates", "{}") ?: "{}")
    val out = mutableListOf<Map<String, Any>>()
    for (k in obj.keys()) {
      val c = obj.getJSONObject(k)
      out.add(mapOf("packageName" to k, "label" to c.optString("label", k), "count" to c.optInt("count"), "lastSeen" to c.optLong("lastSeen")))
    }
    return out
  }

  @Synchronized
  fun enqueue(ctx: Context, item: JSONObject) {
    val p = prefs(ctx)
    val arr = JSONArray(p.getString("queue", "[]") ?: "[]")
    arr.put(item)
    while (arr.length() > MAX_QUEUE) arr.remove(0)
    p.edit().putString("queue", arr.toString()).apply()
  }

  @Synchronized
  fun drain(ctx: Context): List<Map<String, Any?>> {
    val p = prefs(ctx)
    val arr = JSONArray(p.getString("queue", "[]") ?: "[]")
    p.edit().putString("queue", "[]").apply()
    val out = mutableListOf<Map<String, Any?>>()
    for (i in 0 until arr.length()) out.add(toMap(arr.getJSONObject(i)))
    return out
  }

  @Synchronized
  fun clearAll(ctx: Context) {
    prefs(ctx).edit().clear().apply()
  }

  fun toMap(o: JSONObject): Map<String, Any?> = mapOf(
    "id" to o.optString("id"),
    "packageName" to o.optString("packageName"),
    "appLabel" to o.optString("appLabel"),
    "title" to o.optString("title"),
    "text" to o.optString("text"),
    "postedAt" to o.optLong("postedAt"),
  )
}
