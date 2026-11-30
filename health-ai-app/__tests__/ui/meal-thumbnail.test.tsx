import { expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text, View } from 'react-native';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { MealThumbnail } from '../../src/ui/qingshi/MealThumbnail.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

const uri = 'file:///photos/meal.thumb.jpg';
const main = 'file:///photos/meal.jpg';
const label = '餐食缩略图';
const imageStyle = { width: 52, height: 52, borderRadius: 12, resizeMode: 'cover' as const };
const placeholderStyle = { width: 52, height: 52, borderRadius: 12 };
const image = () => screen.getByLabelText(label);

test('缩略图加载成功时直接展示缩略图，并保留布局、裁切、圆角与无障碍标签', async () => {
  await render(<MealThumbnail uri={uri} fallbackUri={main} imageStyle={imageStyle}
    placeholderStyle={placeholderStyle} placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />);

  expect(image().props.source).toEqual({ uri });
  expect(StyleSheet.flatten(image().props.style)).toMatchObject(imageStyle);
  expect(image().props.accessibilityLabel).toBe(label);

  await fireEvent(image(), 'load');
  expect(image().props.source).toEqual({ uri });
  expect(screen.queryByText('照片不可用')).toBeNull();
});

test('缩略图失败时回退到主图，并保留样式与无障碍标签', async () => {
  await render(<MealThumbnail uri={uri} fallbackUri={main} imageStyle={imageStyle}
    placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />);

  expect(image().props.source).toEqual({ uri });
  await fireEvent(image(), 'error');

  expect(image().props.source).toEqual({ uri: main });
  expect(StyleSheet.flatten(image().props.style)).toMatchObject(imageStyle);
  expect(image().props.accessibilityLabel).toBe(label);

  await fireEvent(image(), 'load');
  expect(image().props.source).toEqual({ uri: main });
  expect(screen.queryByText('照片不可用')).toBeNull();
});

test('缩略图和主图均失败时显示自定义占位', async () => {
  await render(<MealThumbnail uri={uri} fallbackUri={main} imageStyle={imageStyle}
    placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />);

  await fireEvent(image(), 'error');
  expect(image().props.source).toEqual({ uri: main });

  await fireEvent(image(), 'error');
  expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.getByText('照片不可用')).toBeTruthy();
});

test('未传自定义占位且两张图均失败时显示默认占位并保留占位样式', async () => {
  await render(<MoonlightProvider>
    <View testID="thumb-host">
      <MealThumbnail uri={uri} fallbackUri={main} imageStyle={imageStyle}
        placeholderStyle={placeholderStyle} accessibilityLabel={label} />
    </View>
  </MoonlightProvider>);

  await fireEvent(image(), 'error');
  await fireEvent(image(), 'error');

  expect(screen.queryByLabelText(label)).toBeNull();
  const host = screen.getByTestId('thumb-host');
  const placeholderView = host.children[0];
  expect(typeof placeholderView).toBe('object');
  if (typeof placeholderView !== 'object' || placeholderView === null) throw new Error('expected placeholder view');
  expect(StyleSheet.flatten(placeholderView.props.style)).toMatchObject({
    ...placeholderStyle,
    overflow: 'hidden',
  });
});

test.each([undefined, main])('相同 URI 或无回退地址时只尝试一次即显示占位，fallbackUri 为 %s', async fallbackUri => {
  await render(<MealThumbnail uri={main} fallbackUri={fallbackUri} imageStyle={imageStyle}
    placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />);

  expect(image().props.source).toEqual({ uri: main });
  await fireEvent(image(), 'error');

  expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.getByText('照片不可用')).toBeTruthy();
});

test('同一图片重复或迟到触发 onError 只推进一次，主图失败后才显示占位', async () => {
  await render(<MealThumbnail uri={uri} fallbackUri={main} imageStyle={imageStyle}
    placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />);
  const thumbError = image().props.onError as () => void;

  await act(async () => {
    thumbError();
    thumbError();
  });
  expect(image().props.source).toEqual({ uri: main });

  await act(async () => {
    thumbError();
  });
  expect(image().props.source).toEqual({ uri: main });

  const mainError = image().props.onError as () => void;
  await act(async () => {
    mainError();
    mainError();
  });
  expect(screen.queryByLabelText(label)).toBeNull();
  expect(screen.getByText('照片不可用')).toBeTruthy();
});

test('列表复用或换图后立即恢复首选源，旧图片迟到的 onError 不会推进新图片', async () => {
  const renderThumb = (preferred: string, fallbackUri?: string) =>
    <MealThumbnail uri={preferred} fallbackUri={fallbackUri} imageStyle={imageStyle}
      placeholder={<Text>照片不可用</Text>} accessibilityLabel={label} />;
  const result = await render(renderThumb(uri, main));

  const oldThumbError = image().props.onError as () => void;
  await fireEvent(image(), 'error');
  const oldMainError = image().props.onError as () => void;
  await fireEvent(image(), 'error');
  expect(screen.getByText('照片不可用')).toBeTruthy();

  const next = 'file:///photos/next.thumb.jpg';
  const nextMain = 'file:///photos/next.jpg';
  await result.rerender(renderThumb(next, nextMain));
  expect(image().props.source).toEqual({ uri: next });
  expect(screen.queryByText('照片不可用')).toBeNull();

  await act(async () => {
    oldThumbError();
    oldMainError();
  });
  expect(image().props.source).toEqual({ uri: next });

  // 换图时旧图尚未报错，随后旧图迟到报错也不能推进新图
  const nextThumbError = image().props.onError as () => void;
  const third = 'file:///photos/third.thumb.jpg';
  const thirdMain = 'file:///photos/third.jpg';
  await result.rerender(renderThumb(third, thirdMain));
  expect(image().props.source).toEqual({ uri: third });

  await act(async () => {
    nextThumbError();
  });
  expect(image().props.source).toEqual({ uri: third });

  // 复用切回最初 URI 后，首轮实例的旧回调同样不会影响新实例
  await result.rerender(renderThumb(uri, main));
  expect(image().props.source).toEqual({ uri });
  await act(async () => {
    oldThumbError();
    oldMainError();
  });
  expect(image().props.source).toEqual({ uri });

  await fireEvent(image(), 'error');
  expect(image().props.source).toEqual({ uri: main });
});
