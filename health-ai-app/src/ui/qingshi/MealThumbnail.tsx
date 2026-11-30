import { useState, type ReactNode } from 'react';
import { Image, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { MealPhotoPlaceholder } from './MealPhotoPlaceholder.tsx';

/**
 * Meal photo thumbnail shared by Home and Records.
 * 先读列表缩略图；旧版本照片没有缩略图时回退到主图，主图也读不到才显示占位。
 */
type Props = {
  uri: string;
  fallbackUri?: string;
  imageStyle: StyleProp<ImageStyle>;
  placeholderStyle?: StyleProp<ViewStyle>;
  placeholder?: ReactNode;
  accessibilityLabel: string;
};

export function MealThumbnail(props: Props) {
  return <ThumbnailSource key={JSON.stringify([props.uri, props.fallbackUri])} {...props} />;
}

function ThumbnailSource({ uri, fallbackUri, imageStyle, placeholderStyle, placeholder, accessibilityLabel }: Props) {
  const sources = fallbackUri && fallbackUri !== uri ? [uri, fallbackUri] : [uri];
  const [attempt, setAttempt] = useState(0);
  const current = sources[attempt];
  return current === undefined
    ? placeholder ?? <MealPhotoPlaceholder style={placeholderStyle} />
    : <Image key={current} source={{ uri: current }} style={imageStyle}
      onError={() => setAttempt(n => n === attempt ? n + 1 : n)} accessibilityLabel={accessibilityLabel} />;
}
