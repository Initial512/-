import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Pressable } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AppDeps } from '../../src/application/deps.ts';
import type { Pending } from '../../src/app/appTypes.ts';
import { AlbumBackfill } from '../../src/app/overlays/AlbumBackfill.tsx';
import { HomeCalendar } from '../../src/app/overlays/HomeCalendar.tsx';
import { useNavigation } from '../../src/app/useNavigation.ts';
import { usePhotoCapture } from '../../src/app/usePhotoCapture.ts';
import { computeStatisticsDate } from '../../src/domain/time/statisticsDate.ts';
import { backfillCapturedAt } from '../../src/features/records/albumBackfill.ts';
import { DatePickerSheet } from '../../src/features/records/DatePickerSheet.tsx';
import { RecordsScreen } from '../../src/features/records/RecordsScreen.tsx';
import { SHEET_TRANSITION_MS } from '../../src/ui/moonlight/Sheet.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';
import { makeEnv, writeFakePhoto } from '../helpers/nodeAdapters.ts';

const datePickerRenders = { homeCalendar: 0, albumBackfill: 0 };

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('../../src/features/records/DatePickerSheet.tsx', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const actual = jest.requireActual<typeof import('../../src/features/records/DatePickerSheet.tsx')>(
    '../../src/features/records/DatePickerSheet.tsx',
  );
  return {
    ...actual,
    DatePickerSheet(props: ComponentProps<typeof DatePickerSheet>) {
      if (props.backfill) datePickerRenders.albumBackfill += 1;
      else datePickerRenders.homeCalendar += 1;
      return ReactActual.createElement(actual.DatePickerSheet, props);
    },
  };
});

function Providers({ children }: React.PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 24, left: 0, right: 0, bottom: 24 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

const samplePending: Pending = {
  source: 'library',
  from: 'records',
  input: {
    clientOpId: 'op-1',
    sourceUri: 'file:///synthetic/album.jpg',
    captureSource: 'library',
    width: 800,
    height: 600,
    capturedAtUtc: Date.UTC(2026, 10, 4, 2, 0),
    captureTzOffsetMin: 480,
  },
};

function makePhotoStub(albumBackfill: Pending | null, onClose: () => void, onConfirm: (date: string, slot: '早餐' | '午餐' | '晚餐' | '加餐') => void) {
  return {
    state: {
      pending: null,
      albumBackfill,
      cameraFrom: null,
      cameraPhoto: null,
      cameraStage: 'capture' as const,
      submitting: false,
      submitMsg: null,
    },
    actions: {
      pick: jest.fn(async () => {}),
      openRecordsCamera: jest.fn(),
      save: jest.fn(async () => {}),
      capture: jest.fn(),
      pickFromCamera: jest.fn(),
      closeCamera: jest.fn(),
      returnHomeFromRecognition: jest.fn(),
      cancelReview: jest.fn(),
      closeBackfill: onClose,
      confirmBackfill: onConfirm,
      retake: jest.fn(),
      recognize: jest.fn(),
    },
  } as unknown as ReturnType<typeof usePhotoCapture>;
}

beforeEach(() => {
  datePickerRenders.homeCalendar = 0;
  datePickerRenders.albumBackfill = 0;
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-11-04T02:00:00Z')); // 2026-11-04 10:00 UTC+8
});

afterEach(() => {
  jest.useRealTimers();
});

test('closed AlbumBackfill renders DatePickerSheet zero times before and after opening while HomeCalendar stays isolated', async () => {
  const today = '2026-11-04';
  const recordDates = ['2026-10-28', '2026-11-02'];
  const onConfirm = jest.fn();
  const selectHomeDate = jest.fn();

  function DualSheetHarness() {
    const [tick, setTick] = useState(0);
    const [homeOpen, setHomeOpen] = useState(false);
    const [backfillOpen, setBackfillOpen] = useState(false);
    const home = useMemo(() => ({
      date: null,
      calendar: homeOpen,
      setCalendar: setHomeOpen,
      select: jest.fn(),
    }), [homeOpen]);
    // Fresh photo object per render mirrors usePhotoCapture() in AppContent.
    const photo = makePhotoStub(
      backfillOpen ? samplePending : null,
      () => setBackfillOpen(false),
      onConfirm,
    );
    return <Providers>
      <HomeCalendar home={home as never} today={today} homeRecordDates={recordDates} selectHomeDate={selectHomeDate} />
      <AlbumBackfill photo={photo} today={today} recordDates={recordDates} minSelectableDate={() => '2026-10-28'} />
      <Pressable testID={`tick-${tick}`} accessibilityRole="button" accessibilityLabel="触发无关重渲染" onPress={() => setTick(v => v + 1)} />
      <Pressable accessibilityRole="button" accessibilityLabel="切换首页日历" onPress={() => setHomeOpen(v => !v)} />
      <Pressable accessibilityRole="button" accessibilityLabel="打开相册补记" onPress={() => setBackfillOpen(true)} />
    </Providers>;
  }

  await render(<DualSheetHarness />);
  expect(datePickerRenders.albumBackfill).toBe(0);
  const homeInitial = datePickerRenders.homeCalendar;

  // Simulates unrelated parent updates (e.g. network toggle x2, recipe draft x5).
  for (let i = 0; i < 7; i += 1) {
    await fireEvent.press(screen.getByRole('button', { name: '触发无关重渲染' }));
  }
  expect(datePickerRenders.albumBackfill).toBe(0);
  expect(datePickerRenders.homeCalendar).toBe(homeInitial);

  // Toggling HomeCalendar only renders HomeCalendar's DatePickerSheet, never AlbumBackfill's.
  await fireEvent.press(screen.getByRole('button', { name: '切换首页日历' }));
  await fireEvent.press(screen.getByRole('button', { name: '切换首页日历' }));
  expect(datePickerRenders.homeCalendar).toBe(homeInitial + 2);
  expect(datePickerRenders.albumBackfill).toBe(0);
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });

  // Actively opening AlbumBackfill renders its DatePickerSheet normally.
  await fireEvent.press(screen.getByRole('button', { name: '打开相册补记' }));
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(screen.getByText('补记日期与餐次')).toBeTruthy();
  expect(datePickerRenders.albumBackfill).toBe(1);
  expect(datePickerRenders.homeCalendar).toBe(homeInitial + 2);

  // Closing runs exit animation cleanly, then subsequent unrelated renders stay at 0.
  await fireEvent.press(screen.getAllByRole('button', { name: '关闭补记日期与餐次' })[0]!);
  expect(screen.queryByText('补记日期与餐次')).toBeNull();
  expect(screen.getByTestId('sheet-panel', { includeHiddenElements: true })).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(SHEET_TRANSITION_MS + 50); });
  expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull();
  const afterClose = datePickerRenders.albumBackfill;

  for (let i = 0; i < 7; i += 1) {
    await fireEvent.press(screen.getByRole('button', { name: '触发无关重渲染' }));
  }
  expect(datePickerRenders.albumBackfill).toBe(afterClose);
  expect(datePickerRenders.homeCalendar).toBe(homeInitial + 2);
  expect(onConfirm).not.toHaveBeenCalled();
});

async function makeRealBackfillFixture() {
  jest.useRealTimers();
  const env = await makeEnv();
  env.clock.t = Date.UTC(2026, 10, 4, 2, 0); // 2026-11-04 10:00 UTC+8 (早餐已到，午餐/加餐/晚餐未到)
  const photoUri = await writeFakePhoto(env.srcDir, 'album-backfill.jpg');
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{
      uri: photoUri,
      width: 800,
      height: 600,
      assetId: null,
      fileName: 'album-backfill.jpg',
      fileSize: 1024,
      type: 'image',
      mimeType: 'image/jpeg',
      duration: null,
      exif: null,
      base64: null,
    }],
  });

  const runQueue = jest.fn(async (_deps: AppDeps, _trigger: string, _jobId?: string) => {});
  const today = computeStatisticsDate(env.clock.t, env.deps.tzOffsetMin());
  expect(today).toBe('2026-11-04');

  function RealBackfillHarness() {
    const { nav, navRef, dispatch, push } = useNavigation();
    const lifetime = useRef({ alive: true, lifecycle: 1 });
    useEffect(() => {
      const mountedLifetime = lifetime.current;
      push({ name: 'records', date: today });
      return () => {
        mountedLifetime.alive = false;
        mountedLifetime.lifecycle += 1;
      };
    }, [push]);
    const minSelectableDate = () => '2026-10-28';
    const photo = usePhotoCapture({
      deps: env.deps,
      nav,
      navRef,
      dispatch,
      push,
      runQueue,
      lifetime,
      refresh: async () => {},
      refreshRecordsAfterMealChange: async () => {},
      bumpDetailEpoch: () => {},
      recordsDate: today,
      minSelectableDate,
      keyState: { kind: 'verified', hasKey: true, pauseReason: null },
    });
    return <Providers>
      <RecordsScreen date={today} today={today} data={null} loading={false} error={false} recordDates={[]}
        hasKey keyPaused={false} toUri={env.deps.files.toUri} onSelectDate={() => {}} onOpenMeal={() => {}}
        onLibrary={() => { void photo.actions.pick('library', 'records', true); }} onBack={() => {}} onReload={() => {}} />
      <AlbumBackfill photo={photo} today={today} recordDates={['2026-10-28']} minSelectableDate={minSelectableDate} />
    </Providers>;
  }

  return { env, runQueue, RealBackfillHarness };
}

test('AlbumBackfill with real usePhotoCapture handles open, unreached-today block, cancel, reopen reset, and confirm enqueue', async () => {
  const { env, runQueue, RealBackfillHarness } = await makeRealBackfillFixture();
  let view: Awaited<ReturnType<typeof render>> | undefined;
  try {
    view = await render(<RealBackfillHarness />);
    expect(datePickerRenders.albumBackfill).toBe(0);

    // 1. Open album backfill from library picker.
    await fireEvent.press(screen.getByRole('button', { name: '从相册补记' }));
    await screen.findByText('补记日期与餐次');
    expect(screen.getByRole('button', { name: /^11月4日/ }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);

    // 2. Today's unreached meal slot (午餐 12:00 / 晚餐 18:30 at 10:00) is blocked with alert and stays open.
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 11月4日' }));
    expect(screen.getByRole('alert')).toHaveTextContent('这一餐的时间 12:00 还没到，暂时不能补记');
    await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 11月4日' }));
    expect(screen.getByRole('alert')).toHaveTextContent('这一餐的时间 18:30 还没到，暂时不能补记');
    expect(screen.getByText('补记日期与餐次')).toBeTruthy();
    expect(await env.deps.db.getAllAsync('SELECT id FROM meals')).toHaveLength(0);
    expect(runQueue).not.toHaveBeenCalled();

    // 3. Pick a past date, then cancel; selection is discarded.
    await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
    await fireEvent.press(screen.getAllByRole('button', { name: '关闭补记日期与餐次' })[0]!);
    await waitFor(() => expect(screen.queryByText('补记日期与餐次')).toBeNull());
    expect(await env.deps.db.getAllAsync('SELECT id FROM meals')).toHaveLength(0);
    expect(runQueue).not.toHaveBeenCalled();

    // 4. Reopen resets date to today, meal slot to 午餐, and clears prior alert.
    await fireEvent.press(screen.getByRole('button', { name: '从相册补记' }));
    await screen.findByText('补记日期与餐次');
    expect(screen.getByRole('button', { name: /^11月4日/ }).props.accessibilityState.selected).toBe(true);
    expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();

    // 5. Select past date + slot and confirm -> persists meal and enqueues job.
    await fireEvent.press(screen.getByRole('button', { name: /^11月2日/ }));
    await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 11月2日' }));
    await waitFor(() => expect(runQueue).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('补记日期与餐次')).toBeNull());

    const saved = await env.deps.db.getFirstAsync<{
      captured_at_utc: number;
      statistics_date: string;
      capture_source: string;
      job_id: string;
    }>(`SELECT m.captured_at_utc, m.statistics_date, p.capture_source, j.id AS job_id
        FROM meals m JOIN meal_photos p ON p.meal_id = m.id JOIN ai_jobs j ON j.photo_id = p.id`);
    expect(saved).toEqual({
      captured_at_utc: backfillCapturedAt('2026-11-02', '晚餐', 480),
      statistics_date: '2026-11-02',
      capture_source: 'library',
      job_id: expect.any(String),
    });
    expect(runQueue).toHaveBeenCalledWith(env.deps, 'manual', saved!.job_id);
  } finally {
    await view?.unmount();
    env.cleanup();
  }
});

test('AlbumBackfill clears a visible unreached-meal alert when closed and reopened without saving', async () => {
  const { env, runQueue, RealBackfillHarness } = await makeRealBackfillFixture();

  async function expectNoSubmission() {
    expect(await env.deps.db.getAllAsync('SELECT id FROM meals')).toHaveLength(0);
    expect(await env.deps.db.getAllAsync('SELECT id FROM meal_photos')).toHaveLength(0);
    expect(await env.deps.db.getAllAsync('SELECT id FROM ai_jobs')).toHaveLength(0);
    expect(runQueue).toHaveBeenCalledTimes(0);
  }

  let view: Awaited<ReturnType<typeof render>> | undefined;
  try {
    view = await render(<RealBackfillHarness />);
    await fireEvent.press(screen.getByRole('button', { name: '从相册补记' }));
    await screen.findByText('补记日期与餐次');
    await fireEvent.press(screen.getByRole('button', { name: '晚餐' }));
    expect(screen.getByRole('button', { name: '晚餐', selected: true })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: '确认补记 11月4日' }));
    await expectNoSubmission();

    const closeButton = within(screen.getByTestId('sheet-panel')).getByRole('button', { name: '关闭补记日期与餐次' });
    const alert = screen.getByRole('alert');
    expect(alert).toBeVisible();
    expect(alert).toHaveTextContent('这一餐的时间 18:30 还没到，暂时不能补记');
    await fireEvent.press(closeButton);
    await waitFor(() => expect(screen.queryByTestId('sheet-panel', { includeHiddenElements: true })).toBeNull());
    await expectNoSubmission();

    await fireEvent.press(screen.getByRole('button', { name: '从相册补记' }));
    await screen.findByText('补记日期与餐次');
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: /^11月4日.*今天$/, selected: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '午餐', selected: true })).toBeOnTheScreen();
    await expectNoSubmission();
  } finally {
    await view?.unmount();
    env.cleanup();
  }
});
