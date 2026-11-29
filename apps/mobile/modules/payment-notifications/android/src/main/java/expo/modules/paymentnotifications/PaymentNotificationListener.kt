package expo.modules.paymentnotifications

import android.app.Notification
import android.content.pm.PackageManager
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject

/**
 * 시스템이 모든 알림을 넘겨주지만, 여기서 바로 걸러 결제 알림만 남긴다.
 * 1) 우리 앱·시스템 알림은 무시
 * 2) 결제처럼 보이지 않으면(금액 + 승인·결제·취소 같은 말, 인증번호·광고 제외) 아무것도 저장하지 않고 버림
 * 3) 사용자가 고른 앱이 아니면 '후보 앱'으로 이름만 기록 (내용은 버림)
 * 4) 고른 앱이면 앱으로 넘긴다 (앱이 꺼져 있으면 기기 안 대기열에 잠시 보관)
 * 정확한 분석은 JS 엔진(SignalParser)이 한다. 여기 규칙은 '저장할지'만 정하는 1차 필터다.
 */
class PaymentNotificationListener : NotificationListenerService() {
  companion object {
    private val AMOUNT = Regex("""(\d{1,3}(,\d{3})+|\d+)(\.\d+)?\s*(원|엔|円|달러|KRW|JPY|USD|EUR|THB|VND|TWD|CNY|HKD|SGD)|(KRW|JPY|USD|EUR|THB|VND|TWD|CNY|HKD|SGD|[¥$€£₩])\s*\d""", RegexOption.IGNORE_CASE)
    private val PAYMENT_WORDS = Regex("승인|결제|사용|취소|환불|매입|일시불|할부|ATM|인출|충전", RegexOption.IGNORE_CASE)
    private val NOT_PAYMENT = Regex("인증\\s*번호|인증\\s*코드|OTP|광고|이벤트|청구\\s*(금액|서|예정)|결제\\s*(예정|일|대금)|명세서|출금\\s*예정|납부|로그인|비밀번호", RegexOption.IGNORE_CASE)

    fun looksLikePayment(text: String): Boolean =
      !NOT_PAYMENT.containsMatchIn(text) && PAYMENT_WORDS.containsMatchIn(text) && AMOUNT.containsMatchIn(text)
  }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    sbn ?: return
    try {
      val ctx = applicationContext
      val pkg = sbn.packageName ?: return
      if (pkg == ctx.packageName || pkg == "android" || pkg.startsWith("com.android.systemui")) return
      val extras = sbn.notification?.extras ?: return
      val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
      val text = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""
      val joined = "$title $text"
      if (!looksLikePayment(joined)) return

      val label = try {
        val pm = ctx.packageManager
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          pm.getApplicationInfo(pkg, PackageManager.ApplicationInfoFlags.of(0))
        } else {
          @Suppress("DEPRECATION")
          pm.getApplicationInfo(pkg, 0)
        }
        pm.getApplicationLabel(info).toString()
      } catch (e: Exception) {
        pkg
      }

      if (!PaymentStore.allowed(ctx).contains(pkg)) {
        PaymentStore.addCandidate(ctx, pkg, label)
        PaymentNotificationsModule.emitCandidate(pkg, label)
        return
      }

      val item = JSONObject()
        .put("id", "${pkg}:${sbn.id}:${sbn.postTime}")
        .put("packageName", pkg)
        .put("appLabel", label)
        .put("title", title)
        .put("text", text)
        .put("postedAt", sbn.postTime)
      if (!PaymentNotificationsModule.emitPayment(PaymentStore.toMap(item))) PaymentStore.enqueue(ctx, item)
    } catch (e: Exception) {
      // 알림 하나를 못 읽어도 서비스는 계속 돈다
    }
  }
}
