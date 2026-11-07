package expo.modules.phototemp

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.Serializable

internal data class PhotoPickerRequest(val id: String, val limit: Int) : Serializable

internal class PhotoPickerContract : AppContextActivityResultContract<PhotoPickerRequest, List<Uri>> {
  override fun createIntent(context: Context, input: PhotoPickerRequest): Intent {
    val request = PickVisualMediaRequest.Builder()
      .setMediaType(PickVisualMedia.ImageOnly)
      .setOrderedSelection(true)
      .build()
    return if (input.limit == 1) PickVisualMedia().createIntent(context, request)
    else PickMultipleVisualMedia(input.limit).createIntent(context, request)
  }

  override fun parseResult(input: PhotoPickerRequest, resultCode: Int, intent: Intent?): List<Uri> =
    if (input.limit == 1) listOfNotNull(PickVisualMedia().parseResult(resultCode, intent))
    else PickMultipleVisualMedia(input.limit).parseResult(resultCode, intent).take(input.limit)
}
