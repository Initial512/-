# SDK 58 prebuilt modules expose SharedRef through the Expo registry.
# Preserve the concrete class names used by the PhotoTemp argument checks.
-keepnames class expo.modules.camera.PictureRef
-keepnames class expo.modules.imagemanipulator.ImageRef
