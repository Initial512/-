import { describe, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { aggregateDashboard, type DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { DatePickerSheet } from '../../src/features/records/DatePickerSheet.tsx';
import { MealCameraScreen, CameraPresentation, type CameraAsset, type CameraPhotoPort } from '../../src/features/meals/MealCameraScreen.tsx';
import { CameraOverlay } from '../../src/app/overlays/CameraOverlay.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { mealTitle } from '../../src/features/meals/presentation.ts';
import type { PhotoTempSaveResult } from '../../modules/photo-temp/index.ts';

const cameraPhotos = { capture: async () => undefined, release: async () => {} };

const mockCameraPermissionRequest = jest.fn(async (): Promise<{ granted: boolean; canAskAgain: boolean }> => ({ granted: false, canAskAgain: false }));
let mockCameraPermissionState = { granted: false, canAskAgain: false };
const mockTakePictureAsync = jest.fn<(options?: unknown) => Promise<{ nativeRefType: 'image'; release: () => void }>>();
const mockSavePictureRef = jest.fn<(ref: unknown, options?: unknown) => Promise<PhotoTempSaveResult>>();
jest.mock('../../src/infrastructure/photos/androidPhotoTemp.ts', () => ({
  getAndroidPhotoTemp: jest.fn(async () => ({ savePictureRef: mockSavePictureRef })),
  releaseAndroidPhoto: jest.fn(async () => {}),
}));
jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-camera', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { View } = jest.requireActual('react-native') as typeof import('react-native');
  class CameraView extends React.Component<object> {
    takePictureAsync = mockTakePictureAsync;
    render() {
      return React.createElement(View, { ...this.props, testID: 'test-camera-view' });
    }
  }
  return {
    CameraView,
    useCameraPermissions: () => [mockCameraPermissionState, mockCameraPermissionRequest, jest.fn()],
  };
});
jest.mock('../../src/features/meals/albumThumbnail.ts', () => ({ readAlbumThumbnail: jest.fn(async () => null) }));

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

const today = '2026-10-26';
const emptyData = () => aggregateDashboard(today, [], null);
const meal: DashboardMeal = {
  id: 'meal-ui-1', capturedAt: Date.UTC(2026, 9, 26, 4, 30), tzOffset: 480, mealType: null,
  status: 'completed', names: ['家常米饭'], photoPath: null, nutrition: null, incomplete: true,
  recognition: { quality: 'reliable', candidateCount: 1 }, photoAvailable: false, captureSource: 'camera', jobState: 'completed',
};

describe('RecordsScreen interactions', () => {
  test('list title is simplified on one line while original names and row data stay intact', async () => {
    const originalNames = ['红油麻辣汤锅（含豆腐、青菜、粉条等）', '冰粉(约一碗)', '红油麻辣汤锅(小份)', '冰粉', '冰粉（小碗）'];
    const record: DashboardMeal = { ...meal, names: [...originalNames], photoPath: 'photos/synthetic.jpg', photoAvailable: true,
      captureSource: 'library', nutrition: { kcal: 427, low: 350, high: 500, protein: 20, fat: 12, carbs: 40 }, incomplete: false };
    const onOpenMeal = jest.fn();
    await render(<Providers><RecordsScreen date={today} today={today} data={aggregateDashboard(today, [record], null)} loading={false} error={false} recordDates={[today]}
      hasKey={false} keyPaused={false} toUri={(p) => `file:///${p}`} onSelectDate={jest.fn()} onOpenMeal={onOpenMeal} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={jest.fn()} /></Providers>);

    const title = screen.getByText('红油麻辣汤锅 ×2、冰粉 ×3');
    expect(title.props.numberOfLines).toBe(1);
    expect(title.props.ellipsizeMode).toBe('tail');
    expect(screen.getByText('12:30')).toBeTruthy();
    expect(screen.queryByText(/可能是导入时间/)).toBeNull();
    // 列表先读缩略图；读不到再回退主图。
    expect(screen.getByLabelText('餐食缩略图').props.source.uri).toBe('file:///photos/synthetic.thumb.jpg');
    await fireEvent(screen.getByLabelText('餐食缩略图'), 'error');
    expect(screen.getByLabelText('餐食缩略图').props.source.uri).toBe('file:///photos/synthetic.jpg');
    await fireEvent.press(screen.getByRole('button', { name: '12:30，427 kcal，查看餐食详情' }));
    expect(onOpenMeal).toHaveBeenCalledWith(record.id);
    expect(record.names).toEqual(originalNames);
    expect(record.nutrition?.kcal).toBe(427);
    expect(mealTitle(record)).toBe(title.props.children);
  });

  test('rapid date choices resolve to the final selected day', async () => {
    const onSelectDate = jest.fn();
    const onBack = jest.fn();
    await render(<Providers><RecordsScreen date={today} today={today} data={emptyData()} loading={false} error={false} recordDates={[]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={onSelectDate} onOpenMeal={jest.fn()} onLibrary={jest.fn()}
      onBack={onBack} onReload={jest.fn()} /></Providers>);

    await fireEvent.press(screen.getByRole('button', { name: '选择日期' }));
    await fireEvent.press(screen.getByRole('button', { name: /10月24日/ }));
    await fireEvent.press(screen.getByRole('button', { name: /10月25日/ }));
    await fireEvent.press(screen.getByRole('button', { name: '查看 10月25日' }));
    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-10-25');
    expect(onBack).not.toHaveBeenCalled(); // RecordsScreen is a bottom-navigation root and intentionally hides its page back control.
  });

  test('meal rows appear and disappear when the owning data snapshot changes', async () => {
    const onOpenMeal = jest.fn();
    const view = await render(<Providers><RecordsScreen date={today} today={today} data={emptyData()} loading={false} error={false} recordDates={[]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={onOpenMeal} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
    expect(screen.getByText('这一天还没有记录')).toBeTruthy();

    await view.rerender(<Providers><RecordsScreen date={today} today={today} data={aggregateDashboard(today, [meal], null)} loading={false} error={false} recordDates={[today]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={onOpenMeal} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
    expect(screen.getByText('家常米饭')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /查看餐食详情/ }));
    expect(onOpenMeal).toHaveBeenCalledWith('meal-ui-1');

    await view.rerender(<Providers><RecordsScreen date={today} today={today} data={emptyData()} loading={false} error={false} recordDates={[]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={onOpenMeal} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
    expect(screen.getByText('这一天还没有记录')).toBeTruthy();
    expect(screen.queryByText('家常米饭')).toBeNull();
  });

  test('local read error exposes a retry button that calls the reload action', async () => {
    const onReload = jest.fn();
    await render(<Providers><RecordsScreen date={today} today={today} data={null} loading={false} error recordDates={[]}
      hasKey={false} keyPaused={false} toUri={(p) => p} onSelectDate={jest.fn()} onOpenMeal={jest.fn()} onLibrary={jest.fn()}
      onBack={jest.fn()} onReload={onReload} /></Providers>);
    expect(screen.getByRole('alert').props.children).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '重新读取' }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });
});

describe('MealCameraScreen permissions and review cancellation', () => {
  test('permanently denied camera permission offers the album fallback without asking again', async () => {
    mockCameraPermissionRequest.mockClear();
    mockCameraPermissionState = { granted: false, canAskAgain: false };
    const onLibrary = jest.fn();
    const onClose = jest.fn();
    await render(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} uri={null} stage="capture" message={null}
      onCapture={jest.fn()} onLibrary={onLibrary} onClose={onClose} onCancelReview={jest.fn()} onRecognize={jest.fn()} /></Providers>);

    expect(screen.getByText(/需要相机权限/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '从相册选择' }));
    expect(onLibrary).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: '关闭相机' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockCameraPermissionRequest).not.toHaveBeenCalled();
  });

  test('requestable camera permission that is denied remains unavailable after the permission state refresh', async () => {
    mockCameraPermissionRequest.mockClear();
    mockCameraPermissionRequest.mockResolvedValueOnce({ granted: false, canAskAgain: false });
    mockCameraPermissionState = { granted: false, canAskAgain: true };
    const props = { uri: null, stage: 'capture' as const, message: null,
      onCapture: jest.fn(), onLibrary: jest.fn(), onClose: jest.fn(), onCancelReview: jest.fn(), onRecognize: jest.fn(), onAiKey: jest.fn() };
    const view = await render(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} {...props} /></Providers>);
    await waitFor(() => expect(mockCameraPermissionRequest).toHaveBeenCalledTimes(1));
    mockCameraPermissionState = { granted: false, canAskAgain: false };
    await view.rerender(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} {...props} /></Providers>);
    expect(screen.getByText(/需要相机权限/)).toBeTruthy();
    expect(mockCameraPermissionRequest).toHaveBeenCalledTimes(1);
  });

  test('closing the failed-save sheet returns to the camera flow without retrying', async () => {
    const onCancelReview = jest.fn();
    const onRecognize = jest.fn();
    await render(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} uri="file:///synthetic/photo.jpg" stage="review" message="保存失败"
      onCapture={jest.fn()} onLibrary={jest.fn()} onClose={jest.fn()} onCancelReview={onCancelReview} onRecognize={onRecognize} /></Providers>);

    expect(screen.getByText('照片已就绪')).toBeTruthy();
    expect(screen.getByRole('header', { name: '照片保存失败' })).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: '关闭照片保存失败' }).at(-1)!);
    expect(onCancelReview).toHaveBeenCalledTimes(1);
    expect(onRecognize).not.toHaveBeenCalled();
  });

  test.each(['success', 'failure', 'cancel', 'unmount', 'rejected handoff'] as const)(
    'camera capture delegates %s to the injected port and keeps ownership explicit',
    async scenario => {
      const previousAppState = AppState.currentState;
      AppState.currentState = 'active';
      mockCameraPermissionState = { granted: true, canAskAgain: true };
      const asset = { uri: 'file:///synthetic/captured.jpg', fileId: 'capture-1' };
      let settle!: (result?: typeof asset) => void;
      let fail!: (error: Error) => void;
      const pending = new Promise<typeof asset | undefined>((resolve, reject) => { settle = resolve; fail = reject; });
      const capture = jest.fn<CameraPhotoPort['capture']>().mockReturnValue(pending);
      const release = jest.fn<CameraPhotoPort['release']>().mockResolvedValue(undefined);
      const onCapture = jest.fn<(asset: CameraAsset, confirmedAt?: number) => void>(() => {
        if (scenario === 'rejected handoff') throw new Error('consumer rejected the photo');
      });
      try {
        const view = await render(<Providers><MealCameraScreen cameraPhotos={{capture, release}}
          uri={null} stage="capture" message={null}
          onCapture={onCapture} onLibrary={jest.fn()} onClose={jest.fn()} onCancelReview={jest.fn()}
          onRecognize={jest.fn()} /></Providers>);
        await fireEvent(screen.getByTestId('test-camera-view'), 'cameraReady');
        await fireEvent.press(screen.getByRole('button', { name: '拍下这一餐' }));
        expect(capture).toHaveBeenCalledTimes(1);
        const isActive = capture.mock.calls[0]![1];
        expect(isActive()).toBe(true);
        if (scenario === 'unmount') {
          await view.unmount();
          expect(isActive()).toBe(false);
        }
        await act(async () => {
          if (scenario === 'failure') fail(new Error('camera failed'));
          else settle(scenario === 'cancel' ? undefined : asset);
        });
        if (scenario === 'success' || scenario === 'rejected handoff') expect(onCapture).toHaveBeenCalledWith(asset, expect.any(Number));
        else expect(onCapture).not.toHaveBeenCalled();
        if (scenario === 'unmount' || scenario === 'rejected handoff') expect(release).toHaveBeenCalledWith(asset);
        else expect(release).not.toHaveBeenCalled();
        if (scenario === 'failure' || scenario === 'rejected handoff') expect(screen.getByText('相机启动失败')).toBeTruthy();
        if (scenario === 'cancel') expect(screen.getByRole('button', { name: '拍下这一餐' }).props.accessibilityState?.disabled).toBe(false);
      } finally {
        AppState.currentState = previousAppState;
      }
    },
  );

  test('CameraOverlay shutter bridges preview rendering, original fallback and late-error isolation', async () => {
    const previousPlatform = Platform.OS;
    const previousAppState = AppState.currentState;
    Platform.OS = 'android';
    AppState.currentState = 'active';
    mockCameraPermissionState = { granted: true, canAskAgain: true };
    const originalA = 'file:///cache/photo-temp/session/a.jpg';
    const previewA = 'file:///cache/photo-temp/session/a.preview.jpg';
    const originalB = 'file:///cache/photo-temp/session/b.jpg';
    const previewB = 'file:///cache/photo-temp/session/b.preview.jpg';
    const pictureRefRelease = jest.fn();
    mockTakePictureAsync.mockResolvedValue({ nativeRefType: 'image', release: pictureRefRelease });
    mockSavePictureRef.mockResolvedValue({
      fileId: '11111111-1111-4111-8111-111111111111', uri: originalA, width: 4000, height: 3000,
      byteSize: 4_800_000, sessionId: 'session', format: 'jpg', qualityPercent: 100,
      previewUri: previewA, previewWidth: 1120, previewHeight: 840, previewByteSize: 120_000,
    });
    const onCapture = jest.fn<(asset: CameraAsset, confirmedAt?: number) => void>();
    const recognize = jest.fn();
    type OverlayPhoto = React.ComponentProps<typeof CameraOverlay>['photo'];
    const makePhoto = ({ from = 'home', uri = null, originalUri = null, stage = 'capture' }: {
      from?: 'home' | null; uri?: string | null; originalUri?: string | null; stage?: 'capture' | 'saving';
    } = {}): OverlayPhoto => ({
      state: {
        cameraFrom: from, cameraPhoto: uri, cameraStage: stage, submitMsg: null,
        pending: originalUri ? { input: { sourceUri: originalUri } } : null,
      },
      actions: {
        capture: onCapture, pickFromCamera: jest.fn(), closeCamera: jest.fn(), returnHomeFromRecognition: jest.fn(),
        cancelReview: jest.fn(), recognize,
      },
    }) as unknown as OverlayPhoto;
    const renderOverlay = (photo: OverlayPhoto) => <Providers><CameraOverlay photo={photo} /></Providers>;

    try {
      const view = await render(renderOverlay(makePhoto()));
      await fireEvent(screen.getByTestId('test-camera-view'), 'cameraReady');
      await fireEvent.press(screen.getByRole('button', { name: '拍下这一餐' }));
      await waitFor(() => expect(mockTakePictureAsync).toHaveBeenCalledTimes(1));
      expect(mockTakePictureAsync).toHaveBeenCalledWith({ pictureRef: true, quality: 1, exif: false, shutterSound: false });
      await waitFor(() => expect(pictureRefRelease).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(mockSavePictureRef).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(onCapture).toHaveBeenCalledTimes(1));
      const [asset, confirmedAt] = onCapture.mock.calls[0]!;
      expect(asset).toMatchObject({ uri: originalA, previewUri: previewA });
      expect(asset.capturedAtUtc).toEqual(expect.any(Number));
      expect(confirmedAt).toEqual(expect.any(Number));
      expect(pictureRefRelease).toHaveBeenCalledTimes(1);

      // 正常先显示有界预览；预览加载失败后，仅展示来源切到该照片原图。
      await view.rerender(renderOverlay(makePhoto({ uri: previewA, originalUri: originalA, stage: 'saving' })));
      const previewImageA = screen.getByLabelText('本次选择的餐食照片');
      expect(previewImageA.props.source).toEqual({ uri: previewA });
      const latePreviewErrorA = previewImageA.props.onError as () => void;
      await fireEvent(previewImageA, 'error');
      expect(screen.getByLabelText('本次选择的餐食照片').props.source).toEqual({ uri: originalA });
      await act(async () => latePreviewErrorA());
      expect(screen.getByLabelText('本次选择的餐食照片').props.source).toEqual({ uri: originalA });

      // 重拍后的旧错误不能替换 B；取消和退出后的旧错误也不能恢复任何预览或重复提交。
      await view.rerender(renderOverlay(makePhoto({ uri: previewB, originalUri: originalB, stage: 'saving' })));
      expect(screen.getByLabelText('本次选择的餐食照片').props.source).toEqual({ uri: previewB });
      await act(async () => latePreviewErrorA());
      expect(screen.getByLabelText('本次选择的餐食照片').props.source).toEqual({ uri: previewB });
      const latePreviewErrorB = screen.getByLabelText('本次选择的餐食照片').props.onError as () => void;

      await view.rerender(renderOverlay(makePhoto()));
      await act(async () => { latePreviewErrorA(); latePreviewErrorB(); });
      expect(screen.queryByLabelText('本次选择的餐食照片')).toBeNull();
      await view.rerender(renderOverlay(makePhoto({ from: null })));
      await act(async () => { latePreviewErrorA(); latePreviewErrorB(); });
      expect(screen.queryByLabelText('本次选择的餐食照片')).toBeNull();
      expect(onCapture).toHaveBeenCalledTimes(1);
      expect(recognize).not.toHaveBeenCalled();
      await view.unmount();
    } finally {
      Platform.OS = previousPlatform;
      AppState.currentState = previousAppState;
    }
  });

  test('denied photo-library permission stays empty and does not query private photos', async () => {
    const { readAlbumThumbnail } = jest.requireActual('../../src/features/meals/albumThumbnail.ts') as typeof import('../../src/features/meals/albumThumbnail.ts');
    const request = jest.fn(async () => ({ granted: false, canAskAgain: false }));
    const latest = jest.fn(async () => 'file:///private/photo.jpg');
    const uri = await readAlbumThumbnail({
      permission: async () => ({ granted: false, canAskAgain: false }), request, latest,
    });
    expect(uri).toBeNull();
    expect(request).not.toHaveBeenCalled();
    expect(latest).not.toHaveBeenCalled();
  });
});


describe('Album backfill date and meal slot sheet', () => {
  test('defaults to today, disables out-of-range days, and confirms the selected date and slot', async () => {
    const onConfirm = jest.fn();
    await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set(['2026-10-24'])}
      onClose={jest.fn()} onPick={jest.fn()} backfill={{ minDate: '2026-10-24', onConfirm }} /></Providers>);
    expect(screen.getByRole('button', { name: /^10月26日/ }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: /10月23日/ }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: /10月27日/ }).props.accessibilityState.disabled).toBe(true);
    expect(screen.getByRole('button', { name: '上个月' }).props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: /10月27日/ }));
    expect(screen.getByRole('button', { name: /^10月26日/ }).props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: /10月24日/ }));
    await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 10月24日' }));
    expect(onConfirm).toHaveBeenCalledWith('2026-10-24', '晚餐');
  });

  test('closing discards the selection without confirming', async () => {
    const onClose = jest.fn();
    const onConfirm = jest.fn();
    await render(<Providers><DatePickerSheet visible selected={today} today={today} recordDates={new Set()}
      onClose={onClose} onPick={jest.fn()} backfill={{ minDate: today, onConfirm }} /></Providers>);
    await fireEvent.press(screen.getAllByRole('button', { name: '关闭补记日期与餐次' })[0]!);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

test('a failed append explains when the user can retry saving', async () => {
  const onSave = jest.fn();
  await render(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} uri="file:///synthetic/append.jpg" stage="review"
    message="这一餐正在识别，完成后再添加照片或修改说明" onCapture={jest.fn()} onLibrary={jest.fn()} onClose={jest.fn()}
    onCancelReview={jest.fn()} onRecognize={onSave} /></Providers>);
  expect(screen.getByRole('alert')).toHaveTextContent('这一餐正在识别，完成后再添加照片或修改说明');
  await fireEvent.press(screen.getByRole('button', { name: '重试' }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: '同意并识别' })).toBeNull();
});

test('historical summary names that day and mixed group retains known subtotal', async () => {
  const date = '2026-10-25';
  const onCamera = jest.fn();
  const known = { ...meal, id: 'known', nutrition: { kcal: 123, low: 100, high: 150, protein: 5, fat: 2, carbs: 20 }, incomplete: false };
  const result = await render(<Providers><RecordsScreen date={date} today={today} data={aggregateDashboard(date, [], null)} loading={false} error={false} recordDates={[]}
    hasKey={false} keyPaused={false} toUri={p => p} onSelectDate={jest.fn()} onOpenMeal={jest.fn()} onLibrary={jest.fn()} onCamera={onCamera} onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
  expect(screen.getByText('当日小结')).toBeTruthy();
  expect(screen.getByText('这一天还没有餐食记录，记录后可回顾各餐摄入。')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '拍照记录' }));
  expect(onCamera).toHaveBeenCalledWith(date);
  await result.rerender(<Providers><RecordsScreen date={date} today={today} data={aggregateDashboard(date, [meal, known], null)} loading={false} error={false} recordDates={[]}
    hasKey={false} keyPaused={false} toUri={p => p} onSelectDate={jest.fn()} onOpenMeal={jest.fn()} onLibrary={jest.fn()} onCamera={onCamera} onBack={jest.fn()} onReload={jest.fn()} /></Providers>);
  expect(screen.getByText('已知 123 kcal · 1 条未计入')).toBeTruthy();
  expect(screen.getByText('当日小结')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '拍照记录' })).toBeNull();
});

test('camera startup error retries without offering system settings', async () => {
  const onRetry = jest.fn(); const onSettings = jest.fn(); const onLibrary = jest.fn();
  await render(<Providers><CameraPresentation uri={null} stage="capture" unavailable cameraError onRetry={onRetry} onSettings={onSettings} onLibrary={onLibrary} onClose={jest.fn()} onTake={jest.fn()} onTorch={jest.fn()} /></Providers>);
  expect(screen.getByText('相机启动失败')).toBeTruthy();
  expect(screen.queryByRole('button', { name: '去开启' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '重试相机' }));
  await fireEvent.press(screen.getByRole('button', { name: '从相册选择' }));
  expect(onRetry).toHaveBeenCalledTimes(1); expect(onLibrary).toHaveBeenCalledTimes(1); expect(onSettings).not.toHaveBeenCalled();
});

test('hardware and close button both guard saving', async () => {
  const onClose = jest.fn();
  await render(<Providers><MealCameraScreen cameraPhotos={cameraPhotos} uri="file:///synthetic.jpg" stage="saving" message={null}
    onCapture={jest.fn()} onLibrary={jest.fn()} onClose={onClose} onCancelReview={jest.fn()} onRecognize={jest.fn()} /></Providers>);
  await fireEvent.press(screen.getByRole('button', { name: '关闭相机' }));
  // The native Modal receives the guarded handler too.
  await fireEvent(screen.getByRole('button', { name: '关闭相机' }), 'requestClose');
  expect(onClose).not.toHaveBeenCalled();
});
