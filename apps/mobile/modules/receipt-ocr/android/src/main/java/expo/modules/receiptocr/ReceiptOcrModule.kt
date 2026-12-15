package expo.modules.receiptocr

import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** 영수증 사진 글자 읽기. 기기 안에서만 처리한다. 한국어·일본어·중국어 모델은 라틴 문자(영어·숫자)도 함께 읽는다. */
class ReceiptOcrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ReceiptOcr")

    AsyncFunction("recognize") { uriString: String, script: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("앱이 준비되지 않았어요")
      val uri = when {
        uriString.startsWith("content://") || uriString.startsWith("file://") -> Uri.parse(uriString)
        else -> Uri.fromFile(File(uriString))
      }
      val image = InputImage.fromFilePath(context, uri)
      val options = when (script) {
        "ja" -> JapaneseTextRecognizerOptions.Builder().build()
        "zh" -> ChineseTextRecognizerOptions.Builder().build()
        else -> KoreanTextRecognizerOptions.Builder().build()
      }
      val recognizer = TextRecognition.getClient(options)
      try {
        val result = Tasks.await(recognizer.process(image))
        // 위에서 아래 순서의 줄 목록 (블록 안 줄까지 펼침)
        result.textBlocks
          .flatMap { it.lines }
          .sortedWith(compareBy({ it.boundingBox?.top ?: 0 }, { it.boundingBox?.left ?: 0 }))
          .map { it.text }
      } finally {
        recognizer.close()
      }
    }.runOnQueue(Queues.DEFAULT)
  }
}
