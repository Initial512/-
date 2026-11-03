import { useState } from 'react';
import { Image, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { MealPhotoPlaceholder } from './MealPhotoPlaceholder.tsx';

/** Meal photo thumbnail shared by Home and Records, with the existing local placeholder on load failure. */
export function MealThumbnail({ uri, imageStyle, placeholderStyle, accessibilityLabel }: {
  uri: string;
  imageStyle: StyleProp<ImageStyle>;
  placeholderStyle?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
}) {
  const [failed, setFailed] = useState(false);
  return failed
    ? <MealPhotoPlaceholder style={placeholderStyle} />
    : <Image source={{ uri }} style={imageStyle} onError={() => setFailed(true)} accessibilityLabel={accessibilityLabel} />;
}
