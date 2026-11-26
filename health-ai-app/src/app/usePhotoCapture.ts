import { useAccountEntry } from '../application/accounts/context.tsx';
import { isWebAccountPreview } from '../config/accountFlags.ts';
import { getAndroidPhotoTemp, releaseAndroidPhoto } from '../infrastructure/photos/androidPhotoTemp.ts';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import type { AppDeps } from '../application/deps.ts';
import { appendMealPhoto } from '../application/appendMealPhoto.ts';
import { createMealEditing } from '../application/mealEditing.ts';
import { submitPhoto } from '../application/submitPhoto.ts';
import { computeMealDateEdit } from '../domain/time/mealDateEdit.ts';
import { computeStatisticsDate, currentTzOffsetMinutes } from '../domain/time/statisticsDate.ts';
import type { CameraAsset, CameraStage } from '../features/meals/MealCameraScreen.tsx';
import { selectPhotoSource, type PhotoSource } from '../features/meals/photoSourceFlow.ts';
import { backfillCapturedAt, clampBackfillDate, retakeLabel, retakePlacement } from '../features/records/albumBackfill.ts';
import { logger } from '../infrastructure/logging/logger.ts';
import { RetakeUnavailableError } from '../infrastructure/persistence/mealRepository.ts';
import type { KeyState, Pending } from './appTypes.ts';
import type { NavState } from './navigation/stack.ts';
import type { useJobQueue } from './useJobQueue.ts';
import type { useLocalSnapshot } from './useLocalSnapshot.ts';
import type { useNavigation } from './useNavigation.ts';

type CameraSession = { from: Pending['from']; origin: NavState; recordsTargetDate?: string };
type PhotoSelection = { photo: Pending; nav: NavState };

export function usePhotoCapture({
  deps, nav, navRef, dispatch, push, refresh, refreshRecordsAfterMealChange, bumpDetailEpoch,
  runQueue, recordsDate, minSelectableDate, lifetime,
}: Pick<ReturnType<typeof useNavigation>, 'nav' | 'navRef' | 'dispatch' | 'push'> & {
  deps: AppDeps | null;
  refresh: ReturnType<typeof useLocalSnapshot>['refresh'];
  refreshRecordsAfterMealChange: () => Promise<void>;
  bumpDetailEpoch: () => void;
  runQueue: ReturnType<typeof useJobQueue>['runQueue'];
  keyState: KeyState;
  recordsDate: string | null;
  minSelectableDate: (day: string) => string;
  lifetime: ReturnType<typeof useLocalSnapshot>['lifetime'];
}) {
  const account = useAccountEntry();
  const managed = isWebAccountPreview() || !!deps?.visionGateway;
  const editing = useMemo(() => deps ? createMealEditing({
    db: deps.db, now: deps.now, tzOffsetMin: deps.tzOffsetMin,
  }) : null, [deps]);
  const [resultMealId, setResultMealId] = useState<string | null>(null);
  const [albumBackfill, updateAlbumBackfill] = useState<PhotoSelection | null>(null);
  const backfillRef = useRef<PhotoSelection | null>(null);
  const [pending, updatePending] = useState<Pending | null>(null);
  const pendingRef = useRef<PhotoSelection | null>(null);
  const [retakeTo, setRetakeTo] = useState<{ mealId: string; label: string } | null>(null);
  const retakeTarget = pending?.retakeOf;
  const cameraRetakeOf = useRef<string | undefined>(undefined);
  const cameraMealId = useRef<string | undefined>(undefined);
  const [cameraSession, updateCameraSession] = useState<CameraSession | null>(null);
  const cameraSessionRef = useRef<CameraSession | null>(null);
  const [cameraPhoto, setCameraPhoto] = useState<string | null>(null);
  const [cameraSource, setCameraSource] = useState<PhotoSource>('camera');
  const [cameraStage, setCameraStage] = useState<CameraStage>('capture');
  const submissionLock = useRef(false);
  const pickerLock = useRef(false);
  const savingFile = useRef<string | undefined>(undefined);
  useEffect(() => {
    return () => {
      for (const fileId of [pendingRef.current?.photo.input.tempFileId, backfillRef.current?.photo.input.tempFileId]) {
        if (fileId !== savingFile.current) void releaseAndroidPhoto(fileId);
      }
    };
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!retakeTarget || !deps || !editing) return;
    let live = true;
    void editing.readRecord(retakeTarget).then((old) => {
      if (live && old) setRetakeTo({ mealId: retakeTarget, label: retakeLabel(old, deps.tzOffsetMin()) });
    }).catch(() => {});
    return () => { live = false; };
  }, [retakeTarget, deps, editing]);

  const isCurrentRoute = useCallback(() => lifetime.current.alive && navRef.current === nav, [lifetime, navRef, nav]);
  const setPending = useCallback((photo: Pending | null) => {
    const previous = pendingRef.current?.photo.input.tempFileId;
    if (previous !== photo?.input.tempFileId && previous !== savingFile.current) void releaseAndroidPhoto(previous);
    pendingRef.current = photo ? { photo, nav } : null;
    updatePending(photo);
  }, [nav]);
  const setAlbumBackfill = useCallback((selection: PhotoSelection | null) => {
    backfillRef.current = selection;
    updateAlbumBackfill(selection);
  }, []);
  const setCameraSession = useCallback((session: CameraSession | null) => {
    cameraSessionRef.current = session;
    updateCameraSession(session);
  }, []);

  const save = useCallback(async (times = 1, recognize = false, selected = pending) => {
    if (!deps || !editing || !isCurrentRoute() || !selected || pendingRef.current?.photo !== selected
      || pendingRef.current.nav !== nav || submissionLock.current) return;
    const generation = lifetime.current.lifecycle;
    const isLive = () => lifetime.current.alive && lifetime.current.lifecycle === generation;
    submissionLock.current = true;
    savingFile.current = selected.input.tempFileId;
    setSubmitting(true);
    setSubmitMsg(null);
    if (selected.from !== 'internal') setCameraStage('saving');

    try {
      if (selected.mealId) {
        const result = await appendMealPhoto(deps, { ...selected.input, mealId: selected.mealId });
        if (isLive()) {
          setCameraSession(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined;
          setResultMealId(null);
          if (isCurrentRoute()) dispatch({ type: 'push', route: { name: 'meal', mealId: selected.mealId, appendJobId: result.jobId } });
        }
        if (isLive()) void runQueue(deps, 'manual', result.jobId);
        if (isLive()) {
          bumpDetailEpoch();
          await Promise.allSettled([refresh(deps), refreshRecordsAfterMealChange()]);
        }
        return;
      }
      // 重新拍摄：新记录沿用被替代记录的统计日和餐次（含补记到历史日期的记录），与相册补记一样通过 capturedAtUtc 写入。
      const retakeOld = selected.retakeOf ? await editing.readRecord(selected.retakeOf) : null;
      const placement = retakeOld ? retakePlacement(retakeOld, deps.tzOffsetMin()) : null;
      const input = selected.retakeOf ? {
        ...selected.input,
        capturedAtUtc: placement?.capturedAtUtc ?? selected.input.capturedAtUtc,
        captureTzOffsetMin: placement ? undefined : selected.input.captureTzOffsetMin,
        retake: { oldMealId: selected.retakeOf, mealType: placement?.mealType ?? null },
      } : selected.input;
      const results = await Promise.all(Array.from({ length: times }, () => submitPhoto(deps, { ...input, recognizeWithConsent: recognize ? true : undefined })));
      if (isLive() && results.some((result) => result.created)) void refreshRecordsAfterMealChange();
      const first = results[0];
      if (selected.from === 'internal') {
        if (isLive() && isCurrentRoute()) setSubmitMsg(`提交 ${times} 次 → 新建 ${results.filter((r) => r.created).length} 条，其余判为重复`);
      } else if (first?.mealId) {
        if (selected.retakeOf && isLive()) cameraRetakeOf.current = undefined;
        if (isLive() && isCurrentRoute()) {
          if (selected.retakeOf) dispatch({ type: 'closeMeal', mealId: selected.retakeOf });

          setResultMealId(first.mealId);
          if (selected.from === 'records' && placement) {
            // 重拍的记录留在原日期，饮食页停在那一天。
            dispatch({ type: 'replaceTop', route: { name: 'records', date: computeStatisticsDate(placement.capturedAtUtc, deps.tzOffsetMin()) } });
          } else if (selected.recordsTargetDate) {
            dispatch({ type: 'replaceTop', route: { name: 'records', date: selected.recordsTargetDate } });
          } else if (selected.from === 'records' && selected.source === 'camera') {
            const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
            dispatch({ type: 'replaceTop', route: { name: 'records', date: currentDay } });
            if (recordsDate && recordsDate !== currentDay) Alert.alert('已记录到今天', '拍照餐食按当前时间记录，饮食页已切换到今天。');
          }
          dispatch({ type: 'openSavedMeal', mealId: first.mealId, from: selected.from === 'records' ? 'records' : 'camera' });
        }
      }
      if (!isLive()) return;
      setPending(null);
      // 识别路径不在这里刷新：runQueue 收尾会刷新一次，回到首页时 route 监听也会刷新，两次快照是重复的。
      if (selected.from !== 'internal') {
        setCameraSession(null); setCameraPhoto(null);
        if (first?.created && first.jobId) void runQueue(deps, 'manual', first.jobId);
      }
      await refresh(deps);
    } catch (error) {
      if (!isLive()) return;
      if (!isCurrentRoute()) {
        setCameraSession(null); setCameraPhoto(null); setPending(null);
        return;
      }
      setSubmitMsg(error instanceof RetakeUnavailableError || (selected.mealId && error instanceof Error)
        ? error.message : selected.retakeOf ? '新照片保存失败，原记录已保留。请重试。' : '保存失败，照片没有留下，请重试。');
      if (selected.from !== 'internal') setCameraStage('review');
    } finally {
      const fileId = savingFile.current;
      savingFile.current = undefined;
      if (!isLive() || pendingRef.current?.photo !== selected) void releaseAndroidPhoto(fileId);
      submissionLock.current = false;
      if (isLive()) setSubmitting(false);
    }
  }, [deps, editing, isCurrentRoute, pending, nav, lifetime, setCameraSession, setPending, refresh, refreshRecordsAfterMealChange,
    bumpDetailEpoch, runQueue, dispatch, recordsDate]);

  const reviewPhoto = useCallback((next: Pending) => {
    setPending(next);
    if (next.from === 'internal') return;
    setCameraSession({ from: next.from, origin: nav, recordsTargetDate: next.recordsTargetDate });
    setCameraPhoto(next.input.sourceUri); setCameraSource(next.source); setCameraStage('review');
    void save(1, false, next);
  }, [setPending, setCameraSession, nav, save]);

  const acceptPhoto = useCallback((asset: CameraAsset, source: PhotoSource, from: Pending['from'], backfill = false) => {
    if (!deps || !isCurrentRoute() || submissionLock.current) {
      void releaseAndroidPhoto(asset.fileId);
      return;
    }
    // 普通新增按快门或选图时刻记餐。饮食空页打开的相机将餐食归到当时选中的统计日。
    const shotAt = source === 'camera' ? asset.capturedAtUtc : undefined;
    let time = shotAt === undefined
      ? { capturedAtUtc: deps.now(), captureTzOffsetMin: deps.tzOffsetMin() }
      : { capturedAtUtc: shotAt, captureTzOffsetMin: currentTzOffsetMinutes(new Date(shotAt)) };
    const session = cameraSessionRef.current;
    const recordsTargetDate = from === 'records' && !backfill && session?.origin === nav ? session.recordsTargetDate : undefined;
    if (recordsTargetDate) {
      const captureDate = computeStatisticsDate(time.capturedAtUtc, time.captureTzOffsetMin);
      if (recordsTargetDate > captureDate) {
        void releaseAndroidPhoto(asset.fileId);
        setSubmitMsg('无法记录到选中的日期，请检查设备时间后重新选择。');
        return;
      }
      if (recordsTargetDate < captureDate) {
        const shifted = computeMealDateEdit({ capturedAtUtc: time.capturedAtUtc, tzOffsetMin: time.captureTzOffsetMin,
          selectedDate: recordsTargetDate, minDate: recordsTargetDate, today: captureDate, now: time.capturedAtUtc });
        time = { ...time, capturedAtUtc: shifted.capturedAtUtc };
      }
    }
    const next: Pending = { source, from, mealId: cameraMealId.current, retakeOf: cameraRetakeOf.current, recordsTargetDate,
      input: { clientOpId: deps.newId(), sourceUri: asset.uri, tempFileId: asset.fileId, captureSource: source, width: asset.width ?? null, height: asset.height ?? null, ...time } };
    if (!next.mealId && backfill && from === 'records' && source === 'library') {
      void releaseAndroidPhoto(backfillRef.current?.photo.input.tempFileId);
      setAlbumBackfill({ photo: next, nav });
      return;
    }
    reviewPhoto(next);
  }, [deps, isCurrentRoute, nav, reviewPhoto, setAlbumBackfill]);

  const pick = useCallback(async (source: PhotoSource, from: Pending['from'], backfill = false, mealId?: string, retakeOf?: string, recordsTargetDate?: string) => {
    if (!deps || !isCurrentRoute() || submissionLock.current || pickerLock.current) return;
    cameraMealId.current = mealId;
    cameraRetakeOf.current = retakeOf;
    setSubmitMsg(null);
    if (source === 'camera') {
      setPending(null); setCameraPhoto(null); setCameraSource('camera'); setCameraStage('capture');
      setCameraSession({ from, origin: nav, recordsTargetDate });
      return;
    }
    const session = cameraSessionRef.current;
    const generation = lifetime.current.lifecycle;
    const canUseResult = () => isCurrentRoute() && lifetime.current.lifecycle === generation && cameraSessionRef.current === session;
    pickerLock.current = true;
    try {
      if (Platform.OS === 'android') {
        const native = await getAndroidPhotoTemp();
        if (!canUseResult()) return;
        const [asset] = await native.pickImages(1);
        if (!canUseResult()) { await releaseAndroidPhoto(asset?.fileId); return; }
        if (asset) acceptPhoto(asset, source, from, backfill);
        else if (!session) { cameraMealId.current = undefined; cameraRetakeOf.current = undefined; }
        return;
      }
      const result = await selectPhotoSource('library', {
        requestCameraPermission: async () => true,
        camera: async () => ({canceled: true, assets: null}),
        library: () => ImagePicker.launchImageLibraryAsync({mediaTypes: ['images'], quality: 1}),
      });
      if (!canUseResult()) return;
      if (result.kind === 'selected') acceptPhoto(result.asset, source, from, backfill);
      else if (!session) { cameraMealId.current = undefined; cameraRetakeOf.current = undefined; }
    } catch (error) {
      if (!canUseResult()) return;
      if (error && typeof error === 'object' && 'code' in error && error.code === 'E_IMAGE_TOO_LARGE') {
        Alert.alert('照片尺寸过大', '请选择尺寸较小的照片。');
        setSubmitMsg('照片尺寸过大');
        return;
      }
      Alert.alert('打开相册失败', '请重试，或从拍照入口记录餐食。');
      setSubmitMsg('打开相册失败，请重试。');
      logger.warn('photo.pick_failed', {source});
    } finally { pickerLock.current = false; }
  }, [deps, isCurrentRoute, nav, lifetime, setPending, setCameraSession, acceptPhoto]);

  const openRecordsCamera = useCallback((date: string) => { void pick('camera', 'records', false, undefined, undefined, date); }, [pick]);

  const capture = useCallback((asset: CameraAsset) => {
    if (!cameraSession || cameraSessionRef.current !== cameraSession || cameraSession.origin !== nav
      || cameraStage !== 'capture' || pickerLock.current) {
      void releaseAndroidPhoto(asset.fileId);
      return;
    }
    acceptPhoto(asset, 'camera', cameraSession.from);
  }, [cameraSession, cameraStage, nav, acceptPhoto]);

  const pickFromCamera = useCallback(() => {
    if (cameraSession && cameraSessionRef.current === cameraSession && cameraSession.origin === nav) {
      void pick('library', cameraSession.from, false, cameraMealId.current, cameraRetakeOf.current);
    }
  }, [cameraSession, nav, pick]);

  const closeCamera = useCallback(() => {
    if (!lifetime.current.alive || cameraSessionRef.current !== cameraSession || !cameraSession || submissionLock.current) return;
    setCameraSession(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined; cameraRetakeOf.current = undefined; setSubmitMsg(null);
  }, [cameraSession, lifetime, setCameraSession, setPending]);
  const returnHomeFromRecognition = useCallback(() => {
    if (!lifetime.current.alive || !cameraSession || cameraSessionRef.current !== cameraSession || cameraStage !== 'recognizing') return;
    setCameraSession(null);
    setCameraPhoto(null);
    setResultMealId(null);
    dispatch({ type: 'reset', stack: [{ name: 'home' }] });
  }, [lifetime, cameraSession, cameraStage, setCameraSession, dispatch]);
  const cancelReview = useCallback(() => {
    if (!isCurrentRoute() || !cameraSession || cameraSessionRef.current !== cameraSession || cameraSession.origin !== nav || submissionLock.current) return;
    setPending(null); setCameraPhoto(null); setSubmitMsg(null); setCameraSource('camera'); setCameraStage('capture');
  }, [isCurrentRoute, cameraSession, nav, setPending]);
  const openAiKey = useCallback(() => {
    if (!lifetime.current.alive || !cameraSession || cameraSessionRef.current !== cameraSession || submissionLock.current) return;
    setCameraSession(null); setCameraPhoto(null); setPending(null); cameraMealId.current = undefined; cameraRetakeOf.current = undefined;
    if (managed) account?.open();
    else push({ name: 'aiKey' });
  }, [lifetime, cameraSession, setCameraSession, setPending, push, managed, account]);

  const closeBackfill = useCallback(() => {
    if (lifetime.current.alive && backfillRef.current === albumBackfill) {
      void releaseAndroidPhoto(albumBackfill?.photo.input.tempFileId);
      setAlbumBackfill(null);
    }
  }, [albumBackfill, lifetime, setAlbumBackfill]);
  const confirmBackfill = useCallback((date: string, slot: Parameters<typeof backfillCapturedAt>[1]) => {
    if (!deps || !isCurrentRoute() || !albumBackfill || albumBackfill.nav !== nav
      || backfillRef.current !== albumBackfill || submissionLock.current) return;
    const currentDay = computeStatisticsDate(deps.now(), deps.tzOffsetMin());
    const selectedDate = clampBackfillDate(date, minSelectableDate(currentDay), currentDay);
    const photo = albumBackfill.photo;
    const tz = deps.tzOffsetMin();
    const next = { ...photo, backfilledAt: `${selectedDate} ${slot}`, input: { ...photo.input,
      capturedAtUtc: backfillCapturedAt(selectedDate, slot, tz), captureTzOffsetMin: tz } };
    setAlbumBackfill(null);
    reviewPhoto(next);
  }, [deps, isCurrentRoute, nav, albumBackfill, minSelectableDate, setAlbumBackfill, reviewPhoto]);

  const retake = useCallback((mealId: string) => {
    const below = navRef.current.stack.at(-2)?.name;
    void pick('camera', below === 'records' ? 'records' : 'home', false, undefined, mealId);
  }, [navRef, pick]);
  const clearResult = useCallback(() => {
    if (isCurrentRoute()) setResultMealId(null);
  }, [isCurrentRoute]);
  // 保存即识别：不预先授权，保存成功后 save() 以 targetJobId 定向启动队列，授权与 Key 校验由 jobRunner/keyGate 负责。
  const recognize = useCallback(() => { void save(1, false); }, [save]);

  return {
    state: {
      resultMealId, pending, albumBackfill: albumBackfill?.nav === nav ? albumBackfill.photo : null,
      retakeTo: retakeTarget && retakeTo?.mealId === retakeTarget ? retakeTo.label : undefined,
      cameraFrom: cameraSession?.from ?? null, cameraPhoto, cameraSource, cameraStage, submitting, submitMsg,
    },
    actions: { pick, openRecordsCamera, save, capture, pickFromCamera, closeCamera, returnHomeFromRecognition, cancelReview, openAiKey, closeBackfill, confirmBackfill, retake, clearResult, recognize },
  };
}
