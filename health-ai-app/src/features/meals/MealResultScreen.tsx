import type { FoodCorrection, StoredFoodCorrection } from '../../domain/meals/manualNutrition.ts';
import { createRecognitionConsentIntent, type RecognitionConsentIntent } from '../../application/recognitionConsentIntent.ts';
import type { IntakePortion } from '../../domain/meals/intakePortion.ts';
import { carryoverWarnings } from '../../domain/meals/intakeCarryover.ts';
import type { ExcludedFood } from '../../domain/recognition/foodRecognition.ts';
import { visibleExcludedEvidence } from '../../domain/recognition/excludedEvidence.ts';
import type { ReplaceSelection } from '../../application/replaceMealPhoto.ts';
import type { MealDetailView } from '../../application/mealDetail.ts';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { summarizeRecognition, excludedEvidenceFromRow } from '../../application/recognitionResult.ts';
import { formatClock, formatDateTime } from '../../domain/time/display.ts';
import { periodOf, type mealPeriod } from '../../domain/meals/period.ts';
import { computeStatisticsDate, currentTzOffsetMinutes } from '../../domain/time/statisticsDate.ts';
import { SurfaceIconButton } from '../../ui/moonlight/Surface.tsx';
import { BackgroundWash } from '../../ui/qingshi/Texture.tsx';
import { Card, colors as qingshi, quietCardShadow, shadow } from '../../ui/qingshi/index.tsx';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog, PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { describeMealStatus, suggestsRetake } from './mealStatus.ts';
import { MealTypeChips, type MealType } from './MealTypeChips.tsx';
import { useScrollTapGuard } from './scrollTapGuard.ts';
import { DatePickerSheet } from '../records/DatePickerSheet.tsx';
import { CorrectionSheet } from './CorrectionSheet.tsx';
import { ManualFoodSheet } from './ManualFoodSheet.tsx';
import { MealDateEditError } from '../../domain/time/mealDateEdit.ts';
import { MealEditDeletedError } from '../../domain/meals/mealEditError.ts';
import { errorCopy, estimateText, mealTitle, recognitionFromRow, retryAction } from './presentation.ts';
import { displayFoodName } from '../../utils/foodDisplay.ts';
import { MealFoodCard, type MealFood } from './MealFoodCard.tsx';
import { MealDishesCard, MealPortionCard, RecognitionResultPhotos, RecognitionResultSummary, usePhotoPagerSelection, type PortionGroup } from './RecognitionResultContent.tsx';

/** D1 / D2 / D3 / D7 / D8（W1-09）。照片、AI、营养分三处写（F-01）；菜单只放能用的项（K4）。 */
export function MealResultScreen({ meal, record, refreshingError, hasKey, pauseReason, running, historicalExcluded, photoUri: initialPhotoUri, photos, replacement, onResolveReplace, pendingAppend, onResolveAppend, onAppend, photoCount, consentMatches, onBack, onComplete, onRetry, onRetake, onAiKey, onConfirmDelete, onConfirmDeletePhoto, onCorrect, onOpenAppendJob, onChangePhotoIntake, onCorrectFood, managed = false, edit, presentation = 'detail', detailLoading = false, detailError, detailWarning, onReloadDetail, retakePending, onResolveRetake }: {
  managed?: boolean;
  detailLoading?: boolean; detailError?: string | null; detailWarning?: string | null; onReloadDetail?: () => void;
  retakePending?: MealDetailView['retake'];
  onResolveRetake?: (keepBoth: boolean) => Promise<string | void>;
  replacement?: (NonNullable<MealDetailView['replacement']> & { uri: string }) | null;
  onResolveReplace?: (accept: boolean, selection?: ReplaceSelection) => Promise<void>;
  photos?: { id: string; uri: string; thumbnailUri?: string; available: boolean }[];
  pendingAppend?: MealDetailView['pendingAppend'];
  onResolveAppend?: (jobId: string, indices: number[]) => Promise<void>;
  onAppend?: (source: 'camera' | 'library') => void;
  presentation?: 'result' | 'detail';
  onOpenAppendJob?: (jobId: string) => void;
  onChangePhotoIntake?: (photoId: string | null, ratio: IntakePortion) => Promise<void>;
  onCorrectFood?: (edit: FoodCorrection) => Promise<void>;
  edit?: {
    today: string; minDate: string; recordDates: readonly string[];
    saveDate: (date: string) => Promise<void>; saveType: (slot: MealType) => Promise<void>;
    refresh: () => Promise<void>;
  };
  meal: DashboardMeal | null; record: MealDetailView['record']; refreshingError: boolean; hasKey: boolean | null; pauseReason: string | null; running: boolean;
  historicalExcluded?: ExcludedFood[];
  photoUri: string | null; photoCount: number; consentMatches: boolean; onBack: () => void; onRetry: (intent: RecognitionConsentIntent, targetPhotoId?: string) => Promise<void>; onRetake: () => void;
  onComplete: (slot: ReturnType<typeof mealPeriod>) => Promise<void>;
  onConfirmDeletePhoto?: (photoId: string) => Promise<void>;
  onAiKey: () => void; onConfirmDelete: (unapprovedOnly?: boolean) => Promise<boolean>; onCorrect: (description: string, photoId: string | undefined, intent: RecognitionConsentIntent) => Promise<void>;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const inset = useSafeAreaInsets();
  const { height, width, fontScale } = useWindowDimensions();
  const tapGuard = useScrollTapGuard();
  const [selectedSlot, setSelectedSlot] = useState<ReturnType<typeof mealPeriod> | null>(null);
  const [editor, setEditor] = useState<'date' | 'type' | null>(null);
  const [editSlot, setEditSlot] = useState<MealType>('午餐');
  const [editError, setEditError] = useState<string | null>(null);
  const editBusy = useRef(false);
  const editSaved = useRef(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => { editSaved.current = false; }, [editor]);
  const [original, setOriginal] = useState(false);
  const originalPager = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'deleteUnapproved' | 'deletePhoto' | 'photoOnly' | null>(null);
  const [photoToDelete, setPhotoToDelete] = useState<string | null>(null);
  const [correctionVisible, setCorrectionVisible] = useState(false);
  const [correctionPhotoId, setCorrectionPhotoId] = useState<string | null>(null);
  const [manualFood, setManualFood] = useState<{ foodId: string | null; existingId?: string; name: string; portion: string } | null>(null);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [brokenPhotos, setBrokenPhotos] = useState<Record<string, boolean>>({});
  const [appendSource, setAppendSource] = useState(false);
  const [foodSelections, setFoodSelections] = useState<Record<string, number[]>>({});
  const [replacementSelections, setReplacementSelections] = useState<Record<string, ReplaceSelection>>({});
  const replacementSelection = replacementSelections[replacement?.jobId ?? ''] ?? {
    removedFoodIds: replacement?.policy.defaultRemovedIds ?? [],
    selectedIndices: replacement?.foods?.map((_, i) => i) ?? [],
  };
  const setReplacementSelection = (value: ReplaceSelection) => { if (replacement) setReplacementSelections(prev => ({ ...prev, [replacement.jobId]: value })); };
  const selectedFoods = foodSelections[pendingAppend?.jobId ?? ''] ?? [];
  const actionLock = useRef(false);
  // 延迟动作随页面卸载一起取消，避免卸载后仍 setState / 导航。
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => { const pending = timers.current; return () => { pending.forEach(clearTimeout); pending.clear(); }; }, []);
  const later = (run: () => void, ms: number) => {
    const id = setTimeout(() => { timers.current.delete(id); run(); }, ms);
    timers.current.add(id);
  };
  const fallbackPhoto = { id: record?.photo_id || 'original', uri: initialPhotoUri ?? '', available: !!initialPhotoUri, thumbnailUri: undefined };
  const photoList = photos?.length ? photos : initialPhotoUri || record?.photo_id ? [fallbackPhoto] : [];
  const currentIndex = Math.max(0, Math.min(photoIndex, photoList.length - 1));
  const originalSelection = usePhotoPagerSelection(currentIndex, photoList.length, width, setPhotoIndex);
  const selectedPhoto = photoList[currentIndex] ?? fallbackPhoto;
  const photoUri = selectedPhoto.uri;
  const previousPhotos = useRef(photos);
  useEffect(() => {
    const previous = previousPhotos.current;
    previousPhotos.current = photos;
    const restored = photos?.filter(photo => photo.available && previous?.some(old => old.id === photo.id && !old.available));
    if (restored?.length) setBrokenPhotos(broken => {
      const next = { ...broken };
      for (const photo of restored) delete next[photo.id];
      return next;
    });
  }, [photos]);
  const photoUnavailable = !!brokenPhotos[selectedPhoto.id];
  const markBroken = () => setBrokenPhotos(prev => ({ ...prev, [selectedPhoto.id]: true }));
  const [busy, setBusy] = useState(false);
  const intakeLock = useRef(false);
  const [savingIntake, setSavingIntake] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const changeIntake = async (photoId: string | null, ratio: IntakePortion) => {
    if (!onChangePhotoIntake || intakeLock.current) return;
    intakeLock.current = true;
    setSavingIntake(true);
    setIntakeError(null);
    try { await onChangePhotoIntake(photoId, ratio); }
    catch { setIntakeError('摄入比例暂时无法更新，请重试。'); }
    finally { intakeLock.current = false; setSavingIntake(false); }
  };
  const [actionError, setActionError] = useState<string | null>(null);
  const status = meal?.status ?? record?.meal_status ?? 'unavailable';
  // 只在 JSON 文本变化时解析：编辑器、确认框、忙碌态切换都会重渲染本组件。
  const resultJson = record?.result_json;
  const recognition = useMemo(() => (resultJson ? recognitionFromRow({ result_json: resultJson } as NonNullable<typeof record>) : null), [resultJson]);
  const ratioWarnings = useMemo(() => carryoverWarnings(resultJson), [resultJson]);
  const ratioWarningNames = `${ratioWarnings.slice(0, 3).map(item => item.display_name).join('、')}${ratioWarnings.length > 3 ? ' 等' : ''}`;
  // The active revision is authoritative; accepted append jobs retain their own single-photo candidates.
  const snapshotJson = record?.snapshot_foods_json;
  const snapshotFoods = useMemo<{ id?: string; source_photo_id?: string | null; intake_ratio?: number; whole_dish?: number; display_name: string; kcal: number; estimated_portion_g?: number | null; visible_count?: [number, number] | null }[]>(() => {
    try { return JSON.parse(snapshotJson ?? '[]'); } catch { return []; }
  }, [snapshotJson]);
  const correctionsJson = record?.food_corrections_json;
  const corrections = useMemo<(StoredFoodCorrection & { source_photo_id?: string | null })[]>(() => {
    try { return JSON.parse(correctionsJson ?? '[]'); } catch { return []; }
  }, [correctionsJson]);
  const originsJson = record?.food_source_photos_json;
  const foodsByPhoto = useMemo(() => {
    let origins: { foods?: Record<string, string | null>; corrections?: Record<string, string | null> } = {};
    try { origins = JSON.parse(originsJson ?? '{}'); } catch { /* Older snapshots may lack this projection. */ }
    const groups = new Map<string | null, MealFood[]>();
    const add = (source: string | null, food: MealFood) => {
      const group = groups.get(source);
      if (group) group.push(food);
      else groups.set(source, [food]);
    };
    for (const food of snapshotFoods) {
      const source = food.id ? origins.foods?.[food.id] : undefined;
      add(source === undefined ? food.source_photo_id ?? null : source, food);
    }
    for (const food of corrections) {
      if (!food.display_name) continue;
      const source = origins.corrections?.[food.id];
      add(source === undefined ? food.source_photo_id ?? null : source, {
        id: food.id, existingId: food.id, display_name: food.display_name, intake_ratio: food.intake_ratio,
        kcal: food.estimate ? food.estimate.nutrients.kcal * food.intake_ratio : null, portion_note: food.portion_note,
      });
    }
    if (!snapshotFoods.length && !corrections.length && recognition?.food_items.length) {
      for (const food of recognition.food_items) add(record?.job_photo_id ?? record?.photo_id ?? null, {
        display_name: food.display_name, kcal: null, estimated_portion_g: food.estimated_portion_g,
      });
    }
    return groups;
  }, [corrections, originsJson, recognition, record?.job_photo_id, record?.photo_id, snapshotFoods]);
  const availablePhotoIndices = photoList.flatMap((photo, index) => photo.available && photo.uri && !brokenPhotos[photo.id] ? [index] : []);
  const correctionIndex = photoList.findIndex(photo => photo.id === correctionPhotoId);
  const evidence = useMemo(() => {
    const current = excludedEvidenceFromRow(resultJson ? { result_json: resultJson } : null);
    return { excluded: [...current.excluded, ...(historicalExcluded ?? [])], portionWarning: current.portionWarning };
  }, [resultJson, historicalExcluded]);
  const unestimated = useMemo(() => {
    if (!recognition || recognition.unreliable_image) return [];
    const countedNames = snapshotFoods.length || corrections.length
      ? [...snapshotFoods.map(food => food.display_name), ...corrections.flatMap(food => food.display_name ? [food.display_name] : [])]
      : recognition.food_items.map(food => food.display_name);
    return visibleExcludedEvidence(evidence.excluded, countedNames);
  }, [recognition, evidence, snapshotFoods, corrections]);
  const missing = !meal && !record;
  const photoUsable = !!photoUri && !photoUnavailable && selectedPhoto.available;
  const recognitionSummary = useMemo(
    () => meal?.recognition ?? summarizeRecognition(resultJson ? 'completed' : record?.job_state, resultJson),
    [meal?.recognition, record?.job_state, resultJson],
  );
  const view = describeMealStatus({ status, recognition: recognitionSummary,
    hasNutrition: !!meal?.nutrition, manualNutrition: meal?.manualNutrition, photoAvailable: photoUsable, hasKey, managed, keyPaused: !!pauseReason, jobState: meal?.jobState ?? record?.job_state });
  const estimate = estimateText(meal?.nutrition);
  const title = mealTitle(meal, record);
  const accessLabel = '登录轻食记';
  const action = retryAction(record, hasKey, pauseReason, managed);
  const failed = view.kind === 'failed';
  const processing = view.kind === 'processing';
  const jobState = meal?.jobState ?? record?.job_state ?? null;
  const jobInFlight = ['queued', 'processing', 'retry_wait'].includes(jobState ?? '');
  // 排队中但没有可用的费用授权：队列不会领取它，必须给用户一个重新确认的入口，否则这一餐永久卡住。
  const awaitingConsent = !!record && !replacement && ['queued', 'retry_wait'].includes(record.job_state)
    && (record.consent_state !== 'granted' || !consentMatches || record.remaining_requests === 0);
  const canDeleteUnapproved = record?.meal_status === 'queued' && record.job_state === 'queued'
    && record.attempts === 0 && !record.consent_state && photoCount === 1 && !record.idempotency_key?.startsWith(APPEND_PREFIX)
    // 与 cancelMeal(unapprovedOnly) 对齐前端可见的条件；任务数 / 请求记录只有后端能查，仍由后端兜底。
    && record.revision === 1 && !meal?.nutrition && !snapshotFoods.length && !unestimated.length;
  const changeBlock = replacement ? '请先确认或放弃待确认局部纠正，再添加照片或修改说明' : awaitingConsent ? '请先识别这张照片，再添加照片或修改说明' : jobInFlight ? '这一餐正在识别，完成后再添加照片或修改说明' : pendingAppend ? '请先确认或放弃待确认新增食物，再添加照片或修改说明' : null;
  const canCorrectFood = !!onCorrectFood && !!record && !changeBlock && !running && !retakePending;
  const intakeBlocked = savingIntake || busy || running || !!changeBlock || !!retakePending;
  const openManualFood = (food?: MealFood) => {
    if (!canCorrectFood) return;
    setManualFood(food ? { foodId: food.existingId ? null : food.id ?? null, existingId: food.existingId,
      name: food.display_name, portion: food.portion_note ?? '' } : { foodId: null, name: '', portion: '' });
  };
  // 重新拍摄只给单张照片、没有任何食物估算、也没有在途识别的记录；旧记录由调用方在新照片保存后处理。
  const canRetake = !retakePending && photoCount === 1 && !missing && !meal?.nutrition && !snapshotFoods.length && !unestimated.length && !jobInFlight;
  // 结果页只有识别出食物时才给「添加照片」；未识别时只留「重新拍摄」。
  const hasFoods = !!meal?.nutrition || snapshotFoods.length > 0;
  // Evidence-only results still represent a real photo: keep correction and append available.
  const hasEvidence = hasFoods || unestimated.length > 0;
  const startRetake = () => { setActionError(null); onRetake(); };
  const resolveRetake = async (keepBoth: boolean) => {
    if (!onResolveRetake || actionLock.current) return;
    actionLock.current = true; setBusy(true); setActionError(null);
    try {
      const message = await onResolveRetake(keepBoth);
      if (message) setActionError(message);
    } catch { setActionError('暂时无法更新重新拍摄状态，请重试。'); }
    finally { actionLock.current = false; setBusy(false); }
  };
  const resolveReplacement = async (accept: boolean, photoOnly = false) => {
    if (!onResolveReplace || actionLock.current) return;
    actionLock.current = true; setBusy(true); setActionError(null);
    try { if (accept) await onResolveReplace(true, photoOnly ? { removedFoodIds: [], selectedIndices: [], confirmPhotoOnly: true } : replacementSelection); else await onResolveReplace(false); setConfirm(null); }
    catch (error) { setActionError(error instanceof Error ? error.message : '确认失败，请重试'); }
    finally { actionLock.current = false; setBusy(false); }
  };
  const appendDisabled = busy || running || processing || !!changeBlock || missing || !onAppend || photoCount >= 5;
  const startAppend = () => {
    if (changeBlock || photoCount >= 5) { setActionError(changeBlock ?? '每餐最多 5 张照片'); return; }
    if (busy || running || processing || missing || !onAppend) return;
    setActionError(null); setAppendSource(true);
  };
  const resolveFoods = async (indices: number[]) => {
    if (!pendingAppend || !onResolveAppend || actionLock.current) return;
    actionLock.current = true; setBusy(true); setActionError(null);
    try { await onResolveAppend(pendingAppend.jobId, indices); }
    catch (error) { setActionError(error instanceof Error ? error.message : '确认失败，请重试'); }
    finally { actionLock.current = false; setBusy(false); }
  };
  const capturedAt = meal?.capturedAt ?? record?.captured_at_utc ?? null;
  const tz = meal?.tzOffset ?? record?.local_tz_offset_min ?? currentTzOffsetMinutes();
  const slot = selectedSlot ?? periodOf(meal?.mealType ?? record?.meal_type, capturedAt === null ? '' : formatClock(capturedAt, tz));
  const when = capturedAt ? formatDateTime(capturedAt, tz) : '';
  const body = { color: colors.ink, fontSize: 16, lineHeight: 24, flexShrink: 1 };
  const note = { color: colors.muted, fontSize: 14, lineHeight: 22, flexShrink: 1 };
  const originalDate = record?.statistics_date ?? (capturedAt === null ? '' : computeStatisticsDate(capturedAt, tz));
  const closeEditor = () => { if (!editBusy.current) { setEditor(null); setEditError(null); } };
  const openEditor = (kind: 'date' | 'type') => {
    setSaved(false); setEditError(null); setEditSlot(slot); setEditor(kind);
  };
  const saveEdit = async (date?: string) => {
    if (!edit || editBusy.current) return;
    if (!editSaved.current && editor === 'date' && date === originalDate) { closeEditor(); return; }
    editBusy.current = true; setBusy(true); setEditError(null);
    try {
      if (!editSaved.current) {
        if (editor === 'date' && date) await edit.saveDate(date);
        else await edit.saveType(editSlot);
        editSaved.current = true; setSaved(true);
      }
      await edit.refresh();
      setEditor(null);
    } catch (error) {
      const message = editSaved.current ? '已保存，刷新失败，请重试'
        : error instanceof MealEditDeletedError ? '记录已删除，无法保存。'
          : error instanceof MealDateEditError && error.code === 'future_time' ? error.message
            : editor === 'date' ? '日期保存失败，请重试。' : '餐次保存失败，请重试。';
      setEditError(message);
    } finally { editBusy.current = false; setBusy(false); }
  };
  const doComplete = () => {
    if (busy) return;
    setBusy(true); setActionError(null);
    void onComplete(slot).catch(() => setActionError('餐次保存失败，请重试。')).finally(() => setBusy(false));
  };
  const doRetry = () => {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    const target = replacement?.review.targetPhotoId ?? (selectedPhoto.id === 'original' ? record?.photo_id : selectedPhoto.id);
    void onRetry(createRecognitionConsentIntent(), target).catch((error: unknown) => setActionError(error instanceof Error ? error.message : '暂时无法识别，请重试。'))
      .finally(() => { setBusy(false); });
  };
  const submitCorrection = (hint: string) => {
    if (busy || !hint || changeBlock || !availablePhotoIndices.includes(correctionIndex)) return Promise.resolve();
    setBusy(true);
    const target = correctionPhotoId === 'original' ? record?.photo_id : correctionPhotoId ?? undefined;
    return onCorrect(hint, target, createRecognitionConsentIntent())
      .then(() => setCorrectionVisible(false))
      .finally(() => { setBusy(false); });
  };
  const doDelete = () => {
    if (busy) return;
    setBusy(true); setActionError(null);
    void onConfirmDelete(confirm === 'deleteUnapproved').catch(() => false).then((ok) => { if (!ok) setActionError('删除没有完成，请重试。'); setConfirm(null); }).finally(() => setBusy(false));
  };
  // 菜单行：每行都有同尺寸的描边图标，文字左边缘对齐；进入下一步的行带浅色 ›，删除行不带（它不进下一页）。
  const menuRow = (label: string, icon: IconName, run: () => void, opts: { danger?: boolean; key?: string } = {}) => <Pressable key={opts.key ?? label} accessibilityRole="button" accessibilityLabel={label}
    onPress={() => { setMenu(false); later(run, reduceMotion ? 0 : 240); }} style={({ pressed }) => [s.menuItem, { backgroundColor: pressed ? (opts.danger ? qingshi.dangerTint : colors.pressed) : 'transparent' }]}>
    <Icon name={icon} weight="regular" color={opts.danger ? colors.error : colors.ink} size={20} />
    <Text style={[s.menuLabel, { color: opts.danger ? colors.error : colors.ink }]}>{label}</Text>
    {opts.danger ? null : <Icon name="chevron" color={colors.muted} size={18} />}
  </Pressable>;
  const retake = suggestsRetake(view) && !processing && canRetake;
  // 详情页只在有食物依据时提供添加照片，只在 canRetake 时提供重新拍摄。
  const completedDetail = presentation === 'detail' && status === 'completed' && (hasFoods || unestimated.length > 0);
  const appendJob = record?.idempotency_key?.startsWith(APPEND_PREFIX) && record.job_state !== 'completed' ? record.job_id : null;
  const separatedAppend = !!appendJob && !!onOpenAppendJob;
  const compactDetail = presentation === 'detail' && !missing && !hasEvidence && !foodsByPhoto.size
    && !replacement && !pendingAppend && !separatedAppend
    && ['queued', 'processing', 'retry_wait', 'failed', 'no_key', 'paused'].includes(view.kind);
  const waitingDetail = compactDetail && view.kind === 'queued';
  useEffect(() => { if (waitingDetail) setMenu(false); }, [waitingDetail]);
  const tiledPhotos = compactDetail && photoList.length > 1 && width >= 360 && fontScale <= 1.3;
  const retryFee = failed && action === 'retry' ? '重试可能产生调用费用' : null;
  const queuedNotice = !completedDetail && !separatedAppend && record && ['queued', 'retry_wait'].includes(record.job_state)
    ? record.consent_state === 'delivery_uncertain'
      ? '上次请求可能已送达，再次识别可能重复计费，需要时请点击「开始识别」重试。'
      : record.consent_state !== 'granted' || !consentMatches
        ? managed ? `${compactDetail ? '' : '照片已保存，'}点击「开始识别」后将提交给香港 AI 服务。` : '当前无法使用 AI 识别。'
        : record.remaining_requests === 0
          ? '本次识别请求已发出但没有得到结果，不会自动重试，可点击「开始识别」重试。'
          : compactDetail ? null : '已排队，等待识别。'
    : null;
  const detailAction = hasEvidence ? 'append' : canRetake ? 'retake' : 'none';
  const primary = presentation === 'detail'
    ? detailAction === 'append' ? { icon: 'camera' as const, label: '添加照片', text: '添加照片', run: startAppend }
      : detailAction === 'retake' ? { icon: 'camera' as const, label: '重新拍摄', text: '重新拍摄', run: startRetake }
        : null
    : !failed && action === 'retry'
    ? { icon: 'retry' as const, label: awaitingConsent ? '开始识别' : '继续识别这份餐食', text: awaitingConsent ? '开始识别' : '继续识别', run: doRetry }
    : failed && (action !== 'retake' || canRetake) && (action !== 'diagnostics' || managed)
    ? { icon: action === 'retry' ? 'retry' as const : action === 'retake' ? 'camera' as const : 'person' as const,
      label: action === 'retry' ? '重新识别这份餐食' : action === 'retake' ? '重新拍摄' : accessLabel, text: action === 'retry' ? '重试' : action === 'retake' ? '重新拍摄' : '登录',
      run: action === 'retry' ? doRetry : action === 'retake' ? startRetake : onAiKey }
    : managed && (view.kind === 'no_key' || view.kind === 'paused') ? { icon: 'person' as const, label: accessLabel, text: '登录', run: onAiKey }
      : retake ? { icon: 'camera' as const, label: '重新拍摄', text: '重新拍摄', run: startRetake }
        : { icon: processing ? 'home' as const : 'check' as const, label: '完成记录', text: null, run: doComplete };
  if (detailLoading || detailError) return <View style={{ flex: 1, backgroundColor: colors.background, padding: 24, paddingTop: inset.top + 24, gap: 16 }}><PillButton label="返回上一页" onPress={onBack} />{detailLoading ? <ActivityIndicator accessibilityLabel="正在读取餐食详情" /> : <><Text accessibilityRole="alert" style={note}>{detailError}</Text><PillButton label="重新读取" onPress={() => onReloadDetail?.()} /></>}</View>;
  const canEditMetadata = presentation === 'detail' && !!edit && !missing;
  const canDeletePhoto = !jobInFlight && !!onConfirmDeletePhoto && selectedPhoto.id !== 'original';
  const showMenu = !waitingDetail && (presentation === 'result' || canEditMetadata || canDeletePhoto);
  const menuVisible = menu && showMenu;
  const overlayOpen = !!(menuVisible || original || confirm || editor || correctionVisible || appendSource || manualFood);
  const header = <View testID="meal-header" style={[s.top, presentation === 'detail' && { paddingTop: inset.top + 12, paddingBottom: 12, marginBottom: 0 }]}
    importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'}>
    <SurfaceIconButton icon="back" label="返回上一页" onPress={onBack} />
    <Text accessibilityRole="header" style={[s.pageTitle, { color: colors.ink }]}>{presentation === 'result' ? '识别结果' : '餐食详情'}</Text>
    {!showMenu ? <View pointerEvents="none" style={s.headerSpacer} />
      : <SurfaceIconButton icon="more" label="餐食更多操作" opensOverlay onPress={() => setMenu(true)} />}
  </View>;
  const primaryDisabled = presentation === 'detail' ? detailAction === 'append' ? appendDisabled : detailAction === 'retake' && busy : busy || (failed && action === 'retry' && running);
  const correctionLink = availablePhotoIndices.length && (foodsByPhoto.size || unestimated.length) ? (
    <Pressable accessibilityRole="button" accessibilityLabel="不对？补充说明" disabled={busy || running || savingIntake || !!retakePending}
      onPress={() => {
        if (changeBlock) { setActionError(changeBlock); return; }
        setActionError(null);
        const index = availablePhotoIndices.includes(currentIndex) ? currentIndex : availablePhotoIndices[0];
        setCorrectionPhotoId(index === undefined ? null : photoList[index]?.id ?? null);
        setCorrectionVisible(true);
      }} style={({ pressed }) => [s.correctionLink, pressed && { opacity: 0.55 }]}>
      <Icon name="pencil" color={qingshi.action} size={14} />
      <Text style={s.correctionText}>不对？补充说明</Text>
    </Pressable>
  ) : null;
  const photoCards = photoList.map((photo, index) => {
    const label = compactDetail && photoList.length === 1 ? '餐食照片' : `照片 ${index + 1}`;
    const usable = availablePhotoIndices.includes(index);
    const card = <MealFoodCard key={photo.id} label={label} photoMissing={!usable} photoOnly={compactDetail}
      photo={usable ? { uri: photo.uri, thumbnailUri: photo.thumbnailUri,
        openLabel: photoList.length === 1 ? '查看完整餐食照片' : `查看第 ${index + 1} 张完整照片`,
        imageLabel: photoList.length === 1 ? '本机餐食照片' : `第 ${index + 1} 张照片缩略图`,
        onOpen: () => { setPhotoIndex(index); setOriginal(true); } } : undefined}
      foods={foodsByPhoto.get(photo.id) ?? []} locked={intakeBlocked}
      onIntake={onChangePhotoIntake && photo.id !== 'original' ? ratio => { void changeIntake(photo.id, ratio); } : undefined} />;
    return tiledPhotos ? <View key={photo.id} style={s.previewTile}>{card}</View> : card;
  });
  const unassignedFoods = [...foodsByPhoto].filter(([source]) => !photoList.some(photo => photo.id === source));
  const excludedFoods = unestimated.length ? <View style={s.unestimated}>{unestimated.map(food => <View key={food.portion.group} style={s.excludedFood}>
    <View style={s.excludedHeader}>
      <Text style={body}>{displayFoodName(food.display_name)}</Text>
      <Text style={note}>营养未估算</Text>
    </View>
    {food.visual_evidence || food.preparation ? <Text style={note}>{[food.preparation, food.visual_evidence].filter(Boolean).join(' · ')}</Text> : null}
    <Text style={note}>{food.exclusion_reason || (food.portion.scope === 'shared' ? '共享餐食，个人摄入不明' : food.portion.basis || '缺少可靠的份量或摄入依据')}</Text>
  </View>)}</View> : null;
  const centralDishes = recognition?.central_meal?.dishes?.map(displayFoodName).filter(Boolean) ?? [];
  const portionGroups: PortionGroup[] = [
    ...photoList.flatMap((photo, index) => {
      const foods = foodsByPhoto.get(photo.id) ?? [];
      if (!foods.length) return [];
      return [{
        key: photo.id,
        label: `照片 ${index + 1}`,
        showLabel: photoList.length > 1,
        foods,
        onIntake: onChangePhotoIntake && photo.id !== 'original' ? (ratio: IntakePortion) => { void changeIntake(photo.id, ratio); } : undefined,
      }];
    }),
    ...unassignedFoods.map(([source, foods], index) => ({
      key: source ?? 'manual',
      label: source === null ? '未关联照片' : `来源照片不可用 ${index + 1}`,
      showLabel: photoList.length > 1 || source === null,
      foods,
      onIntake: onChangePhotoIntake ? (ratio: IntakePortion) => { void changeIntake(source, ratio); } : undefined,
    })),
  ];
  return <View style={{ flex: 1, backgroundColor: qingshi.background }}>
    <BackgroundWash />
    {presentation === 'detail' ? header : null}
    <ScrollView testID="meal-content" {...tapGuard.scrollProps} showsVerticalScrollIndicator={false} style={{ flex: 1 }} importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'} contentContainerStyle={{ paddingTop: presentation === 'detail' ? 0 : inset.top + 12, minHeight: presentation === 'detail' ? undefined : height, paddingBottom: inset.bottom + 24 }} keyboardShouldPersistTaps="handled">
      {presentation === 'result' ? header : null}
      {!compactDetail ? <RecognitionResultPhotos photos={photoList} index={currentIndex} broken={brokenPhotos}
        showHint={presentation === 'result'}
        onBroken={id => setBrokenPhotos(prev => ({ ...prev, [id]: true }))} onSelect={setPhotoIndex}
        onOpen={index => { setPhotoIndex(index); setOriginal(true); }} /> : null}
      {detailWarning ? <View style={{ padding: 20 }}><Text accessibilityRole="alert" style={note}>{detailWarning}</Text><PillButton label="重新读取" onPress={() => onReloadDetail?.()} /></View> : null}
      {retakePending ? <View style={{ padding: 20, gap: 8 }}>
        <Text accessibilityRole="alert" style={note}>{retakePending.last_error === 'replacement_files_incomplete'
          ? '重新拍摄尚未完成，新照片文件不完整，原记录已保留。'
          : retakePending.last_error === 'original_not_discardable' ? '原记录现在无法替换，两条记录均已保留。'
          : '重新拍摄尚未完成，原记录已保留。'}</Text>
        <PillButton label="重试完成重新拍摄" disabled={busy} onPress={() => void resolveRetake(false)} />
        <PillButton label="保留两条记录" disabled={busy} onPress={() => void resolveRetake(true)} />
      </View> : null}
      {!compactDetail ? <>
        <RecognitionResultSummary nutrition={meal?.nutrition}
          headline={missing ? '暂不可用' : view.headline} value={estimate.value} unit={estimate.unit}
          eyebrow={presentation === 'detail' && meal?.nutrition ? '本餐热量' : undefined}
          dateText={presentation === 'detail' ? when : undefined}
          status={presentation === 'result' && !missing && !separatedAppend ? view : undefined}
          title={!missing && (view.kind === 'estimated' || view.kind === 'needs_rerecognition') ? title : undefined} />
        {!missing ? <MealDishesCard dishes={centralDishes} /> : null}
        {excludedFoods ? <Card style={s.excludedCard}>
          {view.kind !== 'recognized_unestimated' ? <Text style={note}>部分食物缺少可靠的份量、个人摄入或营养依据，暂未计入。</Text> : null}
          {excludedFoods}
        </Card> : null}
        {!missing ? <MealPortionCard groups={portionGroups} locked={intakeBlocked} /> : null}
      </> : <Card style={s.panel}>
        <View testID="meal-status-content" style={s.compactContent}>
          <View style={[s.summaryHeading, s.compactHeading]}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.unknown, { color: colors.ink, flexShrink: 1 }]}>{view.headline}</Text>
            {when ? <View style={s.datePill}><Text style={s.summaryDate}>{when}</Text></View> : null}
          </View>
          {photoCards.length ? <View style={tiledPhotos ? s.statusPhotos : s.stackedPhotos}>{photoCards}</View> : <Text style={note}>照片不可用</Text>}
          {failed ? <View style={s.status}>
            <Text style={note}>{record?.last_error_class ? errorCopy(record.last_error_class, managed) : '请稍后重试'}</Text>
            {retryFee ? <Text style={note}>{retryFee}</Text> : null}
          </View> : null}
          {view.kind === 'queued' && hasKey === null ? <Text style={note}>{view.ai}</Text> : null}
          {view.kind === 'paused' ? <Text style={note}>请稍后重试</Text> : null}
        </View>
      </Card>}
      <View style={[s.details, compactDetail && s.compactActions]}>
        {presentation === 'result' || missing || completedDetail || separatedAppend || compactDetail ? null : <View accessible accessibilityLabel={`${view.photo}，${view.ai}`} style={s.statusLine}>
          <Text style={note}>{view.ai} · {view.photo}</Text>
        </View>}
        {refreshingError ? <Text accessibilityLiveRegion="polite" style={note}>读取更新失败，以下为上次读取结果</Text> : null}
        {view.kind === 'unreliable' && recognition?.food_items.length ? <Text style={note}>以下只是可能的线索，图片不够可靠，不计入今日估算。</Text> : null}
        {ratioWarnings.length ? <Text accessibilityRole="alert" style={note}>重新识别后，{ratioWarningNames}无法安全匹配原比例，已重置为 1 份，请确认。</Text> : null}
        {intakeError ? <Text accessibilityRole="alert" style={note}>{intakeError}</Text> : null}
          {compactDetail ? null : missing ? <Text style={note}>记录可能已被删除</Text> : failed && !separatedAppend ? <Text style={note}>{errorCopy(record?.last_error_class, managed)} · {view.detail}</Text>
            : ['processing', 'needs_rerecognition', 'recognized_unestimated', 'unreliable', 'no_food', 'invalid', 'queued', 'no_key', 'paused', 'retry_wait'].includes(view.kind)
              && !(view.kind === 'processing' && (completedDetail || separatedAppend))
              ? <Text style={note}>{view.detail}</Text> : null}
          {queuedNotice ? <Text style={[note, !compactDetail && s.center]}>{queuedNotice}</Text> : null}
          {!separatedAppend && awaitingConsent && presentation === 'detail' ? hasKey && !pauseReason
            ? <PillButton variant="primary" icon="retry" label="开始识别" disabled={busy || running} busy={busy} onPress={() => { setActionError(null); doRetry(); }} />
            : managed && hasKey !== null ? <PillButton label={accessLabel} onPress={onAiKey} /> : null : null}
          {presentation === 'detail' && failed && !separatedAppend && !replacement && !jobInFlight && photoUsable
            ? <PillButton icon="retry" label="重新识别" disabled={busy || running} busy={busy} onPress={doRetry} /> : null}
          {canDeleteUnapproved ? <PillButton variant="text" label="删除本次记录" disabled={busy}
            onPress={() => { setActionError(null); setConfirm('deleteUnapproved'); }} /> : null}
          {appendJob && onOpenAppendJob ? <PillButton label={failed ? '查看新增照片的识别失败' : '查看新增照片识别'} onPress={() => onOpenAppendJob(appendJob)} /> : null}
          {record?.idempotency_key?.startsWith(APPEND_PREFIX) && record.last_error_class && !separatedAppend ? <Text accessibilityLiveRegion="polite" style={note}>照片已加入，更新失败，沿用上次结果</Text> : null}
          {replacement ? <View style={{ gap: 12 }}>
            <Text accessibilityRole="header" style={[body, { fontWeight: '700' }]}>待确认局部纠正</Text>
            <Image source={{ uri: replacement.uri }} resizeMode="contain" style={{ height: 200, width: '100%' }} accessibilityLabel="所选纠正照片" />
            <Text style={note}>只识别所选照片。确认后按勾选局部更新，其他照片不会重新识别。</Text>
            {replacement.foods ? <>
              <Text style={body}>将移除的旧食物</Text>
              {replacement.oldFoods.map(food => <Pressable key={food.id} accessibilityRole="checkbox" accessibilityLabel={`移除${displayFoodName(food.display_name)}，${Math.round(food.kcal_est * (food.intake_ratio ?? 1))} kcal`}
                accessibilityState={{ checked: replacementSelection.removedFoodIds.includes(food.id), disabled: busy }} disabled={busy}
                onPress={() => setReplacementSelection({ ...replacementSelection, removedFoodIds: replacementSelection.removedFoodIds.includes(food.id) ? replacementSelection.removedFoodIds.filter(id => id !== food.id) : [...replacementSelection.removedFoodIds, food.id] })}
                style={[s.menuRow, { borderColor: colors.rule }]}>
                <Icon name={replacementSelection.removedFoodIds.includes(food.id) ? 'check' : 'plus'} color={qingshi.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {Math.round(food.kcal_est * (food.intake_ratio ?? 1))} kcal</Text>
              </Pressable>)}
              <Text style={body}>将加入的新食物</Text>
              {replacement.foods.map((food, index) => <Pressable key={index} accessibilityRole="checkbox" accessibilityLabel={`加入${displayFoodName(food.display_name)}，${food.kcal} kcal`}
                accessibilityState={{ checked: replacementSelection.selectedIndices.includes(index), disabled: busy }} disabled={busy}
                onPress={() => setReplacementSelection({ ...replacementSelection, selectedIndices: replacementSelection.selectedIndices.includes(index) ? replacementSelection.selectedIndices.filter(i => i !== index) : [...replacementSelection.selectedIndices, index] })}
                style={[s.menuRow, { borderColor: colors.rule }]}>
                <Icon name={replacementSelection.selectedIndices.includes(index) ? 'check' : 'plus'} color={qingshi.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {food.kcal} kcal</Text>
              </Pressable>)}
              <Text accessibilityLiveRegion="polite" style={note}>确认后 {replacementSelection.selectedIndices.length ? replacement.oldFoods.length - replacementSelection.removedFoodIds.length + replacementSelection.selectedIndices.length : replacement.oldFoods.length} 项食物；热量变化 {replacementSelection.selectedIndices.length ? Math.round(replacement.foods.reduce((n, f, i) => n + (replacementSelection.selectedIndices.includes(i) ? f.kcal ?? 0 : 0), 0) - replacement.oldFoods.reduce((n, f) => n + (replacementSelection.removedFoodIds.includes(f.id) ? f.kcal_est * (f.intake_ratio ?? 1) : 0), 0)) : 0} kcal</Text>
            </> : null}
            {replacement.error ? <Text style={note}>纠正识别失败，沿用原结果。{replacement.error}</Text> : null}
            {replacement.foods?.length ? <PillButton label="确认纠正" variant="primary" busy={busy} onPress={() => { if (!replacementSelection.selectedIndices.length) setConfirm('photoOnly'); else void resolveReplacement(true); }} />
              : hasKey || managed ? <PillButton label={hasKey && !pauseReason ? '重新识别所选照片' : accessLabel} disabled={replacement.state === 'processing' || (replacement.state === 'retry_wait' && consentMatches && record?.consent_state === 'granted' && !!record.remaining_requests)} busy={busy}
                onPress={() => { if (hasKey && !pauseReason) doRetry(); else onAiKey(); }} /> : null}
            {replacement.foods ? <PillButton label="保留原食物" busy={busy} onPress={() => setConfirm('photoOnly')} /> : null}
            <PillButton label="放弃纠正" busy={busy} onPress={() => { void resolveReplacement(false); }} />
          </View> : null}
          {pendingAppend ? <View style={{ gap: 12 }}>
            <Text accessibilityRole="header" style={[body, { fontWeight: '700' }]}>待确认新增食物</Text>
            <Text style={note}>只勾选这餐还未记录的食物，同一盘换角度拍摄可能重复计入。</Text>
            {pendingAppend.foods.map((food, index) => <Pressable key={index} accessibilityRole="checkbox" accessibilityLabel={`${displayFoodName(food.display_name)}，约 ${food.kcal} kcal`}
              accessibilityState={{ checked: selectedFoods.includes(index), disabled: busy }} disabled={busy}
              onPress={() => setFoodSelections(prev => {
                const key = pendingAppend.jobId; const indices = prev[key] ?? [];
                return { ...prev, [key]: indices.includes(index) ? indices.filter(i => i !== index) : [...indices, index] };
              })}
              style={[s.menuRow, { borderColor: colors.rule, gap: 12 }]}>
              <Icon name={selectedFoods.includes(index) ? 'check' : 'plus'} color={qingshi.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {food.kcal} kcal</Text>
            </Pressable>)}
            <PillButton label="确认新增食物" variant="primary" disabled={!selectedFoods.length} busy={busy} onPress={() => { void resolveFoods(selectedFoods); }} />
            <PillButton label="全部放弃" busy={busy} onPress={() => { void resolveFoods([]); }} />
          </View> : null}
          {presentation === 'result' && hasFoods ? <Card style={s.mealTypeCard}>
            <View testID="result-meal-type" style={s.mealTypeSection}>
              <Text style={s.mealTypeLabel}>餐次</Text>
              <MealTypeChips value={slot} onChange={setSelectedSlot} disabled={busy} scrollGuard={tapGuard.guard} />
            </View>
          </Card> : null}
      </View>
      <View style={s.footer}>
        {actionError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{actionError}</Text> : null}
        {primary ? <View style={s.actions}>
          <Pressable testID="result-action" accessibilityRole="button" accessibilityLabel={primary.label} accessibilityHint={primary.text ? undefined : '保存餐次并返回'}
            accessibilityState={{ disabled: primaryDisabled }} disabled={primaryDisabled} onPress={primary.run}
            style={({ pressed }) => [s.actionButton, s.primaryAction, { opacity: primaryDisabled ? 0.45 : pressed ? 0.82 : 1 }]}>
            <Icon name={primary.icon} size={20} color="#FFFFFF" /><Text style={s.primaryActionText}>{primary.text ?? '完成记录'}</Text>
          </Pressable>
        </View> : null}
        {presentation === 'result' && onAppend && !missing && hasEvidence ? <View testID="result-append-row" style={s.actions}>
          <PillButton icon="camera" label="添加照片" onPress={startAppend} style={[s.actionButton, s.secondaryAction]} />
        </View> : null}
        {correctionLink}
        {presentation === 'detail' && hasEvidence && (changeBlock || photoCount >= 5) ? <Text style={[note, s.center]}>{changeBlock ?? '每餐最多 5 张照片'}</Text> : null}
        {!compactDetail && retryFee ? <Text style={[note, s.center]}>{retryFee}</Text> : null}
      </View>
    </ScrollView>
    {correctionVisible ? <CorrectionSheet visible busy={busy} running={running}
      initialDescription={photoCount === 1 ? record?.user_description ?? null : null}
      foods={foodsByPhoto.get(correctionPhotoId) ?? (photoList.length === 1 ? foodsByPhoto.get(null) : undefined)}
      photoCount={photoList.length} selectedIndex={correctionIndex} onSelectPhoto={index => setCorrectionPhotoId(photoList[index]?.id ?? null)}
      availableIndices={availablePhotoIndices} onClose={() => setCorrectionVisible(false)} onSubmit={submitCorrection} /> : null}
    {manualFood && onCorrectFood ? <ManualFoodSheet food={manualFood} onClose={() => setManualFood(null)} onSave={onCorrectFood} /> : null}
    {editor === 'date' && edit ? <DatePickerSheet visible={!busy && !editError} selected={originalDate} today={edit.today} minDate={edit.minDate} confirmPrefix="确认修改"
      recordDates={new Set(edit.recordDates)} onClose={closeEditor} onPick={(date) => { void saveEdit(date); }} /> : null}
    <Sheet visible={editor === 'date' && (busy || !!editError)} title="修改日期" closeDisabled={busy} onClose={() => { if (saved) closeEditor(); else setEditError(null); }}>
      {busy ? <ActivityIndicator accessibilityLabel="正在保存日期" color={colors.ink} /> : <>
        <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{editError}</Text>
        <PillButton label={saved ? '重试刷新' : '返回修改'} onPress={() => { if (saved) void saveEdit(); else setEditError(null); }} />
      </>}
    </Sheet>
    <Sheet closeDisabled={busy} visible={editor === 'type'} title="修改餐次" onClose={closeEditor}>
      <View style={s.correctionBody}>
        <MealTypeChips value={editSlot} onChange={setEditSlot} disabled={busy || saved} />
        {editError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{editError}</Text> : null}
        <PillButton variant="primary" label={saved ? '重试刷新' : '保存餐次'} busy={busy} onPress={() => { void saveEdit(); }} />
      </View>
    </Sheet>
    <Sheet visible={menuVisible} title="餐食操作" onClose={() => setMenu(false)}>
      <View style={s.menuGroup}>
        {canEditMetadata ? <>
          {menuRow('修改日期', 'calendar', () => openEditor('date'))}
          {menuRow('修改餐次', 'meal', () => openEditor('type'))}
          {canDeletePhoto ? <View style={[s.menuDivider, { backgroundColor: colors.rule }]} /> : null}
        </> : null}
        {presentation === 'result' && !jobInFlight && photoUsable ? menuRow('重新识别', 'retry', doRetry) : null}
        {canDeletePhoto ? menuRow('删除当前照片', 'trash', () => {
          setPhotoToDelete(selectedPhoto.id);
          setActionError(null);
          setConfirm('deletePhoto');
        }, { danger: true }) : null}
        {presentation === 'result' ? <>
          {canCorrectFood && !photoList.length && !foodsByPhoto.size
            ? menuRow('补录漏识别食物', 'plus', () => openManualFood()) : null}
          {menuRow('删除这条记录', 'trash', () => { setActionError(null); setConfirm('delete'); }, { danger: true })}
        </> : null}
      </View>
    </Sheet>
    <ConfirmDialog error={actionError} visible={confirm === 'delete' || confirm === 'deleteUnapproved'} title="删除这条饮食记录？" busy={busy} destructive cancelLabel="保留" confirmLabel="删除"
      onCancel={() => setConfirm(null)} onConfirm={doDelete}
      paragraphs={confirm === 'deleteUnapproved' ? ['这张照片和本次排队任务会被删除，不会发送 AI 请求。删除后不能撤销。'] : [
        `这一餐的 ${photoCount} 张照片、识别结果和食物明细会一起删除。${jobInFlight ? '' : '今日估算会重新计算。'}`,
        jobInFlight && '这一餐正在识别。删除后，App 不再接收、也不使用结果。已发给 DeepSeek 的请求仍可能执行并收费。',
        '删除后不能撤销。已经发给 DeepSeek 的照片，App 收不回来。',
      ]} />
    <ConfirmDialog error={actionError} visible={confirm === 'deletePhoto'} title="删除这张餐食照片？"
      busy={busy} destructive cancelLabel="保留" confirmLabel="删除"
      paragraphs={['将删除这张照片及其云端备份，联网后同步到同账号设备。餐食记录、识别结果和营养明细会保留。']}
      onCancel={() => setConfirm(null)} onConfirm={() => {
        if (actionLock.current || !photoToDelete || !onConfirmDeletePhoto) return;
        actionLock.current = true;
        setBusy(true);
        setActionError(null);
        void onConfirmDeletePhoto(photoToDelete).then(() => setConfirm(null),
          () => setActionError('照片删除未完成，请重试。')).finally(() => {
          actionLock.current = false;
          setBusy(false);
        });
      }} />
    <Sheet visible={appendSource} title="添加照片" onClose={() => setAppendSource(false)}>
      <PillButton label="拍照添加" onPress={() => { setAppendSource(false); onAppend?.('camera'); }} />
      <PillButton label="从相册选择" onPress={() => { setAppendSource(false); onAppend?.('library'); }} />
    </Sheet>
    <ConfirmDialog error={actionError} visible={confirm === 'photoOnly'} title="保留原食物？" busy={busy} cancelLabel="返回预览" confirmLabel="确认保留原食物"
      paragraphs={['食物和营养估算未更新。所有旧食物都会保留，不加入新食物。']} onCancel={() => setConfirm(null)} onConfirm={() => { void resolveReplacement(true, true); }} />
    <Modal visible={original} animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={() => setOriginal(false)}
      onShow={Platform.OS === 'web' ? () => originalPager.current?.scrollTo({ x: currentIndex * width, animated: false }) : undefined}>
      <View style={[s.originalModal, { paddingTop: inset.top + 12, paddingBottom: inset.bottom + 16 }]}>
        {photoList.length > 1 ? <ScrollView ref={originalPager} testID="original-photo-pager" horizontal pagingEnabled showsHorizontalScrollIndicator={false}
          contentOffset={{ x: currentIndex * width, y: 0 }} style={{ flex: 1 }}
          onScroll={originalSelection.onScroll} scrollEventThrottle={16} onMomentumScrollEnd={originalSelection.onMomentumScrollEnd}>
          {photoList.map((photo, i) => {
            const usable = photo.available && !!photo.uri && !brokenPhotos[photo.id];
            const current = i === currentIndex;
            return <View key={photo.id} style={{ width, flex: 1, alignItems: 'center', justifyContent: 'center' }}
              importantForAccessibility={current ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!current}>
              {usable ? <Pressable accessibilityRole="button" accessibilityLabel="点击关闭完整照片" onPress={() => setOriginal(false)} style={s.originalImageWrap}>
                <Image onError={() => setBrokenPhotos(prev => ({ ...prev, [photo.id]: true }))} source={{ uri: photo.uri }} resizeMode="contain"
                  style={StyleSheet.absoluteFill} accessibilityLabel={current ? '完整餐食照片，未裁切' : `第 ${i + 1} 张完整餐食照片`} />
              </Pressable> : <Text style={s.originalFallback}>照片不可用</Text>}
            </View>;
          })}
        </ScrollView> : photoUsable ? <Pressable accessibilityRole="button" accessibilityLabel="点击关闭完整照片" onPress={() => setOriginal(false)} style={s.originalImageWrap}>
          <Image onError={markBroken} source={{ uri: photoUri }} resizeMode="contain" style={StyleSheet.absoluteFill} accessibilityLabel="完整餐食照片，未裁切" />
        </Pressable> : <View style={s.originalImageWrap}><Text style={s.originalFallback}>照片不可用</Text></View>}
        <View style={[s.originalCloseWrap, { top: inset.top + 12 }]}>
          <SurfaceIconButton icon="close" label="关闭完整照片" onPress={() => setOriginal(false)} />
        </View>
        {photoList.length > 1 ? <View pointerEvents="none" style={s.originalDots}>
          {photoList.map((photo, i) => <View key={photo.id} style={[s.originalDot, i === currentIndex && s.originalDotActive]} />)}
        </View> : null}
      </View>
    </Modal>
  </View>;
}
const s = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 14 },
  headerSpacer: { width: 48 },
  pageTitle: { flexShrink: 1, fontSize: 18, lineHeight: 26, fontWeight: '700', letterSpacing: -0.2 },
  panel: { padding: 20, marginHorizontal: 20, marginTop: 6, borderRadius: 22, borderColor: qingshi.cardEdge, boxShadow: shadow, gap: 14 },
  status: { gap: 6 },
  statusLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  summaryHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  datePill: { backgroundColor: '#F2F6FB', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  compactContent: { gap: 12 },
  compactHeading: { flexWrap: 'wrap' },
  summaryDate: { color: qingshi.muted, fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'], textAlign: 'right', flexShrink: 1 },
  unknown: { fontSize: 24, lineHeight: 32, fontWeight: '700', letterSpacing: -0.2 },
  statusPhotos: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  stackedPhotos: { gap: 8 },
  previewTile: { width: '48%' },
  compactActions: { marginTop: 12 },
  excludedCard: { padding: 18, marginHorizontal: 20, marginTop: 12, borderRadius: 22, boxShadow: quietCardShadow, gap: 8 },
  unestimated: { gap: 8, paddingHorizontal: 4 },
  excludedFood: { gap: 2 },
  excludedHeader: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  mealTypeCard: { padding: 18, borderRadius: 22, marginTop: 12, boxShadow: quietCardShadow },
  mealTypeSection: { gap: 11 },
  mealTypeLabel: { color: qingshi.text, fontSize: 15.5, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2 },
  footer: { gap: 10, paddingHorizontal: 20, marginTop: 16 },
  center: { textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 12 },
  actionButton: { flex: 1, minHeight: 54, borderRadius: 27, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  primaryAction: {
    backgroundColor: qingshi.text,
    boxShadow: '0px 8px 20px rgba(23,36,59,0.18), 0px 2px 4px rgba(23,36,59,0.08)',
  },
  secondaryAction: {
    borderColor: '#D6E0EC',
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 2px 8px rgba(16,24,40,0.04)',
  },
  primaryActionText: { color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '600', letterSpacing: 0.2, flexShrink: 1 },
  details: { gap: 12, paddingHorizontal: 20 },
  menuRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  menuGroup: { marginHorizontal: -8 }, menuItem: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 8, borderRadius: 14 },
  menuLabel: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '500' }, menuDivider: { height: StyleSheet.hairlineWidth, marginVertical: 6, marginHorizontal: 8 },
  correctionLink: { minHeight: 44, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14 },
  correctionText: { color: qingshi.action, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  correctionBody: { gap: 16 },
  originalModal: { flex: 1, backgroundColor: '#0B101A' },
  originalImageWrap: { flex: 1, width: '100%', alignItems: 'center', justifyContent: 'center' },
  originalFallback: { color: 'rgba(255,255,255,0.72)', fontSize: 14 },
  originalCloseWrap: { position: 'absolute', left: 20, zIndex: 2 },
  originalDots: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingTop: 12 },
  originalDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', opacity: 0.5, boxShadow: '0px 1px 3px rgba(23,36,59,0.25)' },
  originalDotActive: { opacity: 1, transform: [{ scaleX: 2.4 }] },
});
