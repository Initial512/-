package expo.modules.phototemp

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia

internal class PhotoPickerContract(private val limit: Int) : ActivityResultContract<Unit, List<Uri>>() {
  override fun createIntent(context: Context, input: Unit): Intent {
    val request = PickVisualMediaRequest.Builder()
      .setMediaType(PickVisualMedia.ImageOnly)
      .setOrderedSelection(true)
      .build()
    return if (limit == 1) PickVisualMedia().createIntent(context, request)
    else PickMultipleVisualMedia(limit).createIntent(context, request)
  }

  override fun parseResult(resultCode: Int, intent: Intent?): List<Uri> =
    if (limit == 1) listOfNotNull(PickVisualMedia().parseResult(resultCode, intent))
    else PickMultipleVisualMedia(limit).parseResult(resultCode, intent).take(limit)
}
