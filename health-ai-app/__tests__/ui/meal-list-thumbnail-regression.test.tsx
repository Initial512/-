import { describe, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, type DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import { MoonlightHome } from '../../src/features/dashboard/MoonlightHome.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

const today = '2026-10-26';
const expectedThumbStyle = { width: 52, height: 52, borderRadius: 12 };

function makeMeal(id: string, photoPath: string): DashboardMeal {
  return {
    id,
    capturedAt: Date.UTC(2026, 9, 26, 4, 30),
    tzOffset: 480,
    mealType: null,
    status: 'completed',
    names: ['燕麦牛奶'],
    photoPath,
    nutrition: { kcal: 360, low: 320, high: 400, protein: 18, fat: 9, carbs: 50 },
    incomplete: false,
    recognition: { quality: 'reliable', candidateCount: 1 },
    photoAvailable: true,
    captureSource: 'camera',
    jobState: 'completed',
  };
}

describe('首页 MoonlightHome 列表缩略图回退与迟到错误保护', () => {
  const renderHome = (meals: DashboardMeal[]) => (
    <Providers>
      <MoonlightHome
        state={{ kind: 'ready', data: aggregateDashboard(today, meals, null) }}
        hasKey={true}
        pauseReason={null}
        homeDate={today}
        today={today}
        recordDates={[today]}
        onSelectDate={jest.fn()}
        onOpenCalendar={jest.fn()}
        onRecords={jest.fn()}
        onOpenMeal={jest.fn()}
        toUri={p => `file:///${p}`}
        planning={null}
      />
    </Providers>
  );

  test('命中 320px 缩略图 → 缺缩略图回退主图 → 两图均失败显示占位，并保留布局与无障碍标签', async () => {
    await render(renderHome([makeMeal('m-home-1', 'photos/home-meal.jpg')]));

    const img = screen.getByLabelText('最近一餐照片');
    expect(img.props.source).toEqual({ uri: 'file:///photos/home-meal.thumb.jpg' });
    expect(StyleSheet.flatten(img.props.style)).toMatchObject(expectedThumbStyle);

    // 模拟重复与迟到 onError：同一缩略图重复触发只推进一次到主图
    const thumbError = img.props.onError as () => void;
    await act(async () => {
      thumbError();
      thumbError();
    });
    const fallbackImg = screen.getByLabelText('最近一餐照片');
    expect(fallbackImg.props.source).toEqual({ uri: 'file:///photos/home-meal.jpg' });
    expect(StyleSheet.flatten(fallbackImg.props.style)).toMatchObject(expectedThumbStyle);

    // 迟到的旧缩略图错误不能推进主图
    await act(async () => {
      thumbError();
    });
    expect(screen.getByLabelText('最近一餐照片').props.source).toEqual({ uri: 'file:///photos/home-meal.jpg' });

    // 主图也失败后切换占位，不再渲染 Image
    await fireEvent(screen.getByLabelText('最近一餐照片'), 'error');
    expect(screen.queryByLabelText('最近一餐照片')).toBeNull();
  });

  test('相同 URI（无独立缩略图路径）只尝试一次即显示占位，且切图后旧回调不影响新图', async () => {
    const view = await render(renderHome([makeMeal('m-home-same', 'photos/legacy.webp')]));
    const firstImg = screen.getByLabelText('最近一餐照片');
    expect(firstImg.props.source).toEqual({ uri: 'file:///photos/legacy.webp' });
    const oldError = firstImg.props.onError as () => void;

    await fireEvent(firstImg, 'error');
    expect(screen.queryByLabelText('最近一餐照片')).toBeNull();

    // 切换为另一条有缩略图的记录后，旧回调迟到不得推进新图
    await view.rerender(renderHome([makeMeal('m-home-next', 'photos/next-home.jpg')]));
    expect(screen.getByLabelText('最近一餐照片').props.source).toEqual({ uri: 'file:///photos/next-home.thumb.jpg' });
    await act(async () => {
      oldError();
    });
    expect(screen.getByLabelText('最近一餐照片').props.source).toEqual({ uri: 'file:///photos/next-home.thumb.jpg' });
  });
});

describe('记录列表 RecordsScreen 缩略图回退与迟到错误保护', () => {
  const renderRecords = (meals: DashboardMeal[]) => (
    <Providers>
      <RecordsScreen
        date={today}
        today={today}
        data={aggregateDashboard(today, meals, null)}
        loading={false}
        error={false}
        recordDates={[today]}
        hasKey={true}
        keyPaused={false}
        toUri={p => `file:///${p}`}
        onSelectDate={jest.fn()}
        onOpenMeal={jest.fn()}
        onLibrary={jest.fn()}
        onBack={jest.fn()}
        onReload={jest.fn()}
      />
    </Providers>
  );

  test('命中 320px 缩略图 → 缺缩略图回退主图 → 两图均失败显示占位，并保留布局与无障碍标签', async () => {
    await render(renderRecords([makeMeal('m-rec-1', 'photos/rec-meal.jpg')]));

    const img = screen.getByLabelText('餐食缩略图');
    expect(img.props.source).toEqual({ uri: 'file:///photos/rec-meal.thumb.jpg' });
    expect(StyleSheet.flatten(img.props.style)).toMatchObject(expectedThumbStyle);

    const thumbError = img.props.onError as () => void;
    await act(async () => {
      thumbError();
      thumbError();
    });
    const fallbackImg = screen.getByLabelText('餐食缩略图');
    expect(fallbackImg.props.source).toEqual({ uri: 'file:///photos/rec-meal.jpg' });
    expect(StyleSheet.flatten(fallbackImg.props.style)).toMatchObject(expectedThumbStyle);

    await act(async () => {
      thumbError();
    });
    expect(screen.getByLabelText('餐食缩略图').props.source).toEqual({ uri: 'file:///photos/rec-meal.jpg' });

    await fireEvent(screen.getByLabelText('餐食缩略图'), 'error');
    expect(screen.queryByLabelText('餐食缩略图')).toBeNull();
  });

  test('相同 URI 只尝试一次即显示占位，列表换图后旧错误回调不串图', async () => {
    const view = await render(renderRecords([makeMeal('m-rec-same', 'photos/rec-legacy.webp')]));
    const firstImg = screen.getByLabelText('餐食缩略图');
    expect(firstImg.props.source).toEqual({ uri: 'file:///photos/rec-legacy.webp' });
    const oldError = firstImg.props.onError as () => void;

    await fireEvent(firstImg, 'error');
    expect(screen.queryByLabelText('餐食缩略图')).toBeNull();

    await view.rerender(renderRecords([makeMeal('m-rec-next', 'photos/rec-next.jpg')]));
    expect(screen.getByLabelText('餐食缩略图').props.source).toEqual({ uri: 'file:///photos/rec-next.thumb.jpg' });
    await act(async () => {
      oldError();
    });
    expect(screen.getByLabelText('餐食缩略图').props.source).toEqual({ uri: 'file:///photos/rec-next.thumb.jpg' });
  });
});
