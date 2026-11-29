package expo.modules.paymentnotifications

import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PaymentNotificationsModule : Module() {
  companion object {
    @Volatile private var instance: PaymentNotificationsModule? = null
    @Volatile private var hasListeners = false

    /** 앱이 켜져 있고 JS가 듣고 있으면 바로 넘긴다. 넘겼으면 true. */
    fun emitPayment(item: Map<String, Any?>): Boolean {
      val m = instance ?: return false
      if (!hasListeners) return false
      return try {
        m.sendEvent("onPayment", item)
        true
      } catch (e: Exception) {
        false
      }
    }

    fun emitCandidate(pkg: String, label: String) {
      val m = instance ?: return
      if (!hasListeners) return
      try {
        m.sendEvent("onCandidate", mapOf("packageName" to pkg, "label" to label))
      } catch (_: Exception) {}
    }
  }

  private val context get() = requireNotNull(appContext.reactContext) { "React context 없음" }

  override fun definition() = ModuleDefinition {
    Name("PaymentNotifications")
    Events("onPayment", "onCandidate")

    OnCreate { instance = this@PaymentNotificationsModule }
    OnDestroy { if (instance === this@PaymentNotificationsModule) instance = null }
    OnStartObserving { hasListeners = true }
    OnStopObserving { hasListeners = false }

    /** 시스템 설정에서 '알림 접근'이 켜져 있는지. */
    Function("isPermissionGranted") {
      val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
      val me = ComponentName(context, PaymentNotificationListener::class.java)
      flat.split(":").any { ComponentName.unflattenFromString(it) == me }
    }

    /** 알림 접근 설정 화면 열기 (사용자가 직접 켠다). */
    Function("openPermissionSettings") {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }

    Function("getAllowedPackages") { PaymentStore.allowed(context).toList() }
    Function("setAllowedPackages") { packages: List<String> -> PaymentStore.setAllowed(context, packages) }
    Function("getCandidates") { PaymentStore.candidates(context) }
    /** 앱이 꺼져 있을 때 쌓인 결제 알림을 가져오고 기기 대기열에서 지운다. */
    Function("drain") { PaymentStore.drain(context) }
    /** 권한 철회·데이터 삭제 때: 고른 앱·후보·대기열 모두 지움. */
    Function("clearAll") { PaymentStore.clearAll(context) }
  }
}
