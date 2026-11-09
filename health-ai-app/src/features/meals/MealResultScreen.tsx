import type { RecognitionConsentIntent } from '../../application/recognitionConsentIntent.ts';
import { useRecognitionConsent } from './useRecognitionConsent.ts';
import { INTAKE_PORTIONS, type IntakePortion } from '../../domain/meals/intakePortion.ts';
import { carryoverWarnings } from '../../domain/meals/intakeCarryover.ts';
import type { ExcludedFood } from '../../domain/recognition/foodRecognition.ts';
import { visibleExcludedEvidence } from '../../domain/recognition/excludedEvidence.ts';
import type { ReplaceSelection } from '../../application/replaceMealPhoto.ts';
import type { MealDetailView } from '../../application/mealDetail.ts';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Animated, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { DashboardMeal } from '../../domain/dashboard/dashboard.ts';
import { APPEND_PREFIX } from '../../domain/meals/appendOperation.ts';
import { summarizeRecognition, excludedEvidenceFromRow } from '../../application/recognitionResult.ts';
import { formatClock, formatDateTime } from '../../domain/time/display.ts';
import { periodOf, type mealPeriod } from '../records/recordsModel.ts';
import { computeStatisticsDate, currentTzOffsetMinutes } from '../../domain/time/statisticsDate.ts';
import { SurfaceIconButton, Surface } from '../../ui/moonlight/Surface.tsx';
import { NumberText } from '../../ui/oura/Texture.tsx';
import { Card, colors as orea } from '../../ui/oura/index.tsx';
import { Icon, type IconName } from '../../ui/moonlight/Icon.tsx';
import { ConfirmDialog, PillButton } from '../../ui/moonlight/Page.tsx';
import { retryDialogNotice } from './consentCopy.ts';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { describeMealStatus, suggestsRetake } from './mealStatus.ts';
import { MealTypeChips, type MealType } from './MealTypeChips.tsx';
import { DatePickerSheet } from '../records/RecordsScreen.tsx';
import { MealDateEditError } from '../../domain/time/mealDateEdit.ts';
import { MealEditDeletedError } from '../../domain/meals/mealEditError.ts';
import { errorCopy, estimateText, mealTitle, recognitionFromRow, retryAction } from './presentation.ts';
import { displayFoodName } from '../../utils/foodDisplay.ts';
import { StepProgress, type ProgressStep } from '../../ui/oura/premium/index.ts';

/** D1 / D2 / D3 / D7 / D8（W1-09）。照片、AI、营养分三处写（F-01）；菜单只放能用的项（K4）。 */
export function MealResultScreen({ meal, record, refreshingError, hasKey, pauseReason, running, historicalExcluded, photoUri: initialPhotoUri, photos, replacement, onResolveReplace, pendingAppend, onResolveAppend, onAppend, photoCount, consentMatches, onBack, onComplete, onRetry, onRetake, onAiKey, onConfirmDelete, onCorrect, onOpenAppendJob, onChangeIntake, edit, presentation = 'detail', detailLoading = false, detailError, detailWarning, onReloadDetail, retakePending, onResolveRetake }: {
  detailLoading?: boolean; detailError?: string | null; detailWarning?: string | null; onReloadDetail?: () => void;
  retakePending?: MealDetailView['retake'];
  onResolveRetake?: (keepBoth: boolean) => Promise<string | void>;
  replacement?: (NonNullable<MealDetailView['replacement']> & { uri: string }) | null;
  onResolveReplace?: (accept: boolean, selection?: ReplaceSelection) => Promise<void>;
  photos?: { id: string; uri: string; available: boolean }[];
  pendingAppend?: MealDetailView['pendingAppend'];
  onResolveAppend?: (jobId: string, indices: number[]) => Promise<void>;
  onAppend?: (source: 'camera' | 'library') => void;
  presentation?: 'result' | 'detail';
  onOpenAppendJob?: (jobId: string) => void;
  onChangeIntake?: (foodId: string, ratio: IntakePortion) => Promise<void>;
  edit?: {
    today: string; minDate: string; recordDates: readonly string[];
    saveDate: (date: string) => Promise<void>; saveType: (slot: MealType) => Promise<void>;
    refresh: () => Promise<void>;
  };
  meal: DashboardMeal | null; record: MealDetailView['record']; refreshingError: boolean; hasKey: boolean | null; pauseReason: string | null; running: boolean;
  historicalExcluded?: ExcludedFood[];
  photoUri: string | null; photoCount: number; consentMatches: boolean; onBack: () => void; onRetry: (intent: RecognitionConsentIntent) => Promise<void>; onRetake: () => void;
  onComplete: (slot: ReturnType<typeof mealPeriod>) => Promise<void>;
  onAiKey: () => void; onConfirmDelete: (unapprovedOnly?: boolean) => Promise<boolean>; onCorrect: (description: string, photoId: string | undefined, intent: RecognitionConsentIntent) => Promise<void>;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const inset = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [selectedSlot, setSelectedSlot] = useState<ReturnType<typeof mealPeriod> | null>(null);
  const [editor, setEditor] = useState<'date' | 'type' | null>(null);
  const [editSlot, setEditSlot] = useState<MealType>('午餐');
  const [editError, setEditError] = useState<string | null>(null);
  const editBusy = useRef(false);
  const editSaved = useRef(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => { editSaved.current = false; }, [editor]);
  const [original, setOriginal] = useState(false);
  const [menu, setMenu] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'deleteUnapproved' | 'retry' | 'correction' | 'photoOnly' | null>(null);
  const consent = useRecognitionConsent();
  const openFee = (kind: 'retry' | 'correction') => { consent.open(); setConfirm(kind); };
  const closeFee = () => { consent.close(); setConfirm(null); };
  const [correctionVisible, setCorrectionVisible] = useState(false);
  const [description, setDescription] = useState('');
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const correctionTouched = useRef(false);
  const correctionInput = useRef<ComponentRef<typeof TextInput> | null>(null);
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
  const photoList = photos?.length ? photos : [{ id: 'original', uri: initialPhotoUri ?? '', available: !!initialPhotoUri }];
  const currentIndex = Math.min(photoIndex, photoList.length - 1);
  const selectedPhoto = photoList[currentIndex]!;
  const photoUri = selectedPhoto.uri;
  const photoUnavailable = !!brokenPhotos[selectedPhoto.id];
  const markBroken = () => setBrokenPhotos(prev => ({ ...prev, [selectedPhoto.id]: true }));
  const [busy, setBusy] = useState(false);
  const intakeLock = useRef(false);
  const [savingIntake, setSavingIntake] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const changeIntake = async (foodId: string, ratio: IntakePortion) => {
    if (!onChangeIntake || intakeLock.current) return;
    intakeLock.current = true;
    setSavingIntake(true);
    setIntakeError(null);
    try { await onChangeIntake(foodId, ratio); }
    catch { setIntakeError('摄入比例暂时无法更新，请重新打开记录后再试。'); }
    finally { intakeLock.current = false; setSavingIntake(false); }
  };
  const [actionError, setActionError] = useState<string | null>(null);
  useEffect(() => {
    if (photoCount === 1 && !correctionTouched.current && record?.user_description) setDescription(record.user_description);
  }, [record?.user_description, photoCount]);
  const status = meal?.status ?? record?.meal_status ?? 'unavailable';
  // 只在 JSON 文本变化时解析：编辑器、确认框、忙碌态切换都会重渲染本组件。
  const resultJson = record?.result_json;
  const recognition = useMemo(() => (resultJson ? recognitionFromRow({ result_json: resultJson } as NonNullable<typeof record>) : null), [resultJson]);
  const ratioWarnings = useMemo(() => carryoverWarnings(resultJson), [resultJson]);
  const ratioWarningNames = `${ratioWarnings.slice(0, 3).map(item => item.display_name).join('、')}${ratioWarnings.length > 3 ? ' 等' : ''}`;
  // The active revision is authoritative; accepted append jobs retain their own single-photo candidates.
  const snapshotJson = record?.snapshot_foods_json;
  const snapshotFoods = useMemo<{ id?: string; intake_ratio?: IntakePortion; whole_dish?: number; display_name: string; kcal: number; estimated_portion_g?: number | null }[]>(() => {
    try { return JSON.parse(snapshotJson ?? '[]'); } catch { return []; }
  }, [snapshotJson]);
  const displayFoods = snapshotFoods.length ? snapshotFoods : recognition?.food_items;
  const evidence = useMemo(() => {
    const current = excludedEvidenceFromRow(resultJson ? { result_json: resultJson } : null);
    return { excluded: [...current.excluded, ...(historicalExcluded ?? [])], portionWarning: current.portionWarning };
  }, [resultJson, historicalExcluded]);
  const unestimated = useMemo(() => {
    if (!recognition || recognition.unreliable_image) return [];
    const countedNames = snapshotFoods.length
      ? snapshotFoods.map(food => food.display_name)
      : recognition.food_items.map(food => food.display_name);
    return visibleExcludedEvidence(evidence.excluded, countedNames);
  }, [recognition, evidence, snapshotFoods]);
  const portionWarning = !!recognition && !recognition.unreliable_image && (recognition.portion_warning || evidence.portionWarning);
  const missing = !meal && !record;
  const photoUsable = !!photoUri && !photoUnavailable && selectedPhoto.available;
  const view = describeMealStatus({ status, recognition: meal?.recognition ?? summarizeRecognition(record?.result_json ? 'completed' : record?.job_state, record?.result_json),
    hasNutrition: !!meal?.nutrition, photoAvailable: photoUsable, hasKey, keyPaused: !!pauseReason, jobState: meal?.jobState ?? record?.job_state });
  const estimate = estimateText(meal?.nutrition);
  const title = mealTitle(meal, record);
  const action = retryAction(record, hasKey, pauseReason);
  const failed = view.kind === 'failed';
  const processing = view.kind === 'processing';
  const jobState = meal?.jobState ?? record?.job_state ?? null;
  const jobInFlight = ['queued', 'processing', 'retry_wait'].includes(jobState ?? '');
  // 排队中但没有可用的费用授权：队列不会领取它，必须给用户一个重新确认的入口，否则这一餐永久卡住。
  const awaitingConsent = !!record && !replacement && ['queued', 'retry_wait'].includes(record.job_state)
    && (record.consent_state !== 'granted' || !consentMatches || record.remaining_requests === 0);
  const canDeleteUnapproved = record?.meal_status === 'queued' && record.job_state === 'queued'
    && record.attempts === 0 && !record.consent_state && photoCount === 1 && !record.idempotency_key?.startsWith(APPEND_PREFIX);
  const changeBlock = replacement ? '请先确认或放弃待确认局部纠正，再添加照片或修改说明' : awaitingConsent ? '这张照片还没确认费用，确认识别或删除记录后再添加照片或修改说明' : jobInFlight ? '这一餐正在识别，完成后再添加照片或修改说明' : pendingAppend ? '请先确认或放弃待确认新增食物，再添加照片或修改说明' : null;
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
  const retryNotice = retryDialogNotice();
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
    const intent = consent.intent;
    if (busy || running || !intent?.isAvailable()) return;
    setBusy(true); setActionError(null);
    void onRetry(intent).then(closeFee).catch(() => { closeFee(); setActionError('暂时无法重新排队，请重新确认后再试。'); }).finally(() => setBusy(false));
  };
  const doCorrect = () => {
    const hint = description.trim();
    const intent = consent.intent;
    if (busy || running || !hint || !intent?.isAvailable()) return;
    setBusy(true); setCorrectionError(null); setActionError(null);
    void onCorrect(hint, selectedPhoto.id === 'original' ? record?.photo_id : selectedPhoto.id, intent).then(() => { closeFee(); setCorrectionVisible(false); })
      .catch((error: unknown) => {
        setCorrectionError(error instanceof Error ? error.message : '重新识别没有完成，请重试。');
        closeFee(); setCorrectionVisible(true);
      }).finally(() => setBusy(false));
  };
  const doDelete = () => {
    if (busy) return;
    setBusy(true); setActionError(null);
    void onConfirmDelete(confirm === 'deleteUnapproved').catch(() => false).then((ok) => { if (!ok) setActionError('删除没有完成，请重试。'); setConfirm(null); }).finally(() => setBusy(false));
  };
  // 菜单行：每行都有同尺寸的描边图标，文字左边缘对齐；进入下一步的行带浅色 ›，删除行不带（它不进下一页）。
  const menuRow = (label: string, icon: IconName, run: () => void, opts: { danger?: boolean } = {}) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={label}
    onPress={() => { setMenu(false); later(run, reduceMotion ? 0 : 240); }} style={({ pressed }) => [s.menuItem, { backgroundColor: pressed ? (opts.danger ? orea.dangerTint : colors.pressed) : 'transparent' }]}>
    <Icon name={icon} weight="regular" color={opts.danger ? colors.error : colors.ink} size={20} />
    <Text style={[s.menuLabel, { color: opts.danger ? colors.error : colors.ink }]}>{label}</Text>
    {opts.danger ? null : <Icon name="chevron" color={colors.muted} size={18} />}
  </Pressable>;
  const retake = suggestsRetake(view) && !processing && canRetake;
  // 详情页与结果页同一规则：识别出食物才给「添加照片」；没有食物时只在 canRetake 时给「重新拍摄」，否则只给返回，不暗示还能补救。
  const completedDetail = presentation === 'detail' && status === 'completed' && (hasFoods || unestimated.length > 0);
  const appendJob = record?.idempotency_key?.startsWith(APPEND_PREFIX) && record.job_state !== 'completed' ? record.job_id : null;
  const separatedAppend = !!appendJob && !!onOpenAppendJob;
  const detailAction = hasEvidence ? 'append' : canRetake ? 'retake' : 'back';
  const primary = presentation === 'detail'
    ? detailAction === 'append' ? { icon: 'camera' as const, label: '添加照片', text: '添加照片', run: startAppend }
      : detailAction === 'retake' ? { icon: 'camera' as const, label: '重新拍摄', text: '重新拍摄', run: startRetake }
        : { icon: 'back' as const, label: '返回上一页', text: '返回', run: onBack }
    : !failed && action === 'retry'
    ? { icon: 'retry' as const, label: awaitingConsent ? '确认费用并识别' : '继续识别这份餐食', text: awaitingConsent ? '确认费用并识别' : '继续识别', run: () => openFee('retry') }
    : failed && (action !== 'retake' || canRetake)
    ? { icon: action === 'retry' ? 'retry' as const : action === 'retake' ? 'camera' as const : 'settings' as const,
      label: action === 'retry' ? '重新识别这份餐食' : action === 'retake' ? '重新拍摄' : '打开AI与Key', text: action === 'retry' ? '重试' : action === 'retake' ? '重新拍摄' : '去设置',
      run: action === 'retry' ? () => openFee('retry') : action === 'retake' ? startRetake : onAiKey }
    : view.kind === 'no_key' || view.kind === 'paused' ? { icon: 'key' as const, label: '去设置 AI Key', text: '去设置', run: onAiKey }
      : retake ? { icon: 'camera' as const, label: '重新拍摄', text: '重新拍摄', run: startRetake }
        : { icon: processing ? 'home' as const : 'check' as const, label: '完成记录', text: null, run: doComplete };
  if (detailLoading || detailError) return <View style={{ flex: 1, backgroundColor: colors.background, padding: 24, paddingTop: inset.top + 24, gap: 16 }}><PillButton label="返回上一页" onPress={onBack} />{detailLoading ? <ActivityIndicator accessibilityLabel="正在读取餐食详情" /> : <><Text accessibilityRole="alert" style={note}>{detailError}</Text><PillButton label="重新读取" onPress={() => onReloadDetail?.()} /></>}</View>;
  const overlayOpen = !!(menu || original || confirm || editor || correctionVisible || appendSource);
  const header = <View testID="meal-header" style={[s.top, presentation === 'detail' && { paddingTop: inset.top + 12, paddingBottom: 20, marginBottom: 0, backgroundColor: colors.background }]}
    importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'}>
    <SurfaceIconButton icon="back" label="返回上一页" onPress={onBack} />
    <Text accessibilityRole="header" style={[s.pageTitle, { color: colors.ink }]}>{presentation === 'result' ? '识别结果' : '餐食详情'}</Text>
    <SurfaceIconButton icon="more" label="餐食更多操作" opensOverlay onPress={() => setMenu(true)} />
  </View>;
  const primaryDisabled = presentation === 'detail' ? detailAction === 'append' ? appendDisabled : detailAction === 'retake' && busy : busy || (failed && action === 'retry' && running);
  return <View style={{ flex: 1, backgroundColor: colors.background }}>
    {presentation === 'detail' ? header : null}
    <ScrollView testID="meal-content" style={{ flex: 1 }} importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'} contentContainerStyle={{ paddingTop: presentation === 'detail' ? 0 : inset.top + 12, minHeight: presentation === 'detail' ? undefined : height, paddingBottom: inset.bottom + 16 }} keyboardShouldPersistTaps="handled">
      {presentation === 'result' ? header : null}
      {photoList.length > 1 ? <PhotoPager photos={photoList} index={currentIndex} onIndex={setPhotoIndex} broken={brokenPhotos}
        onBroken={(id) => setBrokenPhotos(prev => ({ ...prev, [id]: true }))} onOpen={() => setOriginal(true)} minHeight={Math.min(320, height * 0.37)} /> : <>
      <Pressable accessibilityRole="button" accessibilityLabel={photoUsable ? '查看完整餐食照片' : '照片不可用'} disabled={!photoUsable} onPress={() => setOriginal(true)}
        style={[s.photo, { backgroundColor: orea.surfaceRaised, minHeight: Math.min(320, height * 0.37) }]}>
        {photoUsable && photoUri ? <Image source={{ uri: photoUri }} onError={markBroken} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityLabel="本机餐食照片" /> : <><View style={s.photoPlaceholderIcon}><Icon name="photo" color={orea.blue} size={32} /></View><Text style={[note, { color: colors.muted }]}>照片不可用</Text></>}
        {photoUsable ? <View pointerEvents="none" style={s.photoHint}><Surface radius={18} style={s.photoHintSurface}><Icon name="photo" color={colors.ink} size={16} /><Text style={[note, { fontSize: 12 }]}>查看大图</Text></Surface></View> : null}
      </Pressable>
      </>}
      {photoList.length > 1 ? <View style={{ paddingHorizontal: 20, gap: 8, marginTop: 12 }}>
        <Text style={note}>第 {currentIndex + 1}/{photoList.length} 张</Text>
        <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
          {photoList.map((photo, index) => <Pressable key={photo.id} accessibilityRole="button" accessibilityLabel={`查看第 ${index + 1} 张照片`}
            accessibilityState={{ selected: index === currentIndex }} onPress={() => setPhotoIndex(index)}
            style={{ width: 64, height: 64, borderRadius: 12, overflow: 'hidden', borderWidth: 2, borderColor: index === currentIndex ? orea.blue : colors.rule, justifyContent: 'center' }}>
            {photo.available && !brokenPhotos[photo.id] ? <Image source={{ uri: photo.uri }} resizeMode="cover" style={StyleSheet.absoluteFill}
              onError={() => setBrokenPhotos(prev => ({ ...prev, [photo.id]: true }))} /> : <Text style={note}>不可用</Text>}
          </Pressable>)}
        </ScrollView>
      </View> : null}
      {detailWarning ? <View style={{ padding: 20 }}><Text accessibilityRole="alert" style={note}>{detailWarning}</Text><PillButton label="重新读取" onPress={() => onReloadDetail?.()} /></View> : null}
      {retakePending ? <View style={{ padding: 20, gap: 8 }}>
        <Text accessibilityRole="alert" style={note}>{retakePending.last_error === 'replacement_files_incomplete'
          ? '重新拍摄尚未完成，新照片文件不完整，原记录已保留。'
          : retakePending.last_error === 'original_not_discardable' ? '原记录现在无法替换，两条记录均已保留。'
          : '重新拍摄尚未完成，原记录已保留。'}</Text>
        <PillButton label="重试完成重新拍摄" disabled={busy} onPress={() => void resolveRetake(false)} />
        <PillButton label="保留两条记录" disabled={busy} onPress={() => void resolveRetake(true)} />
      </View> : null}
      <Card style={s.panel}>
        <View style={s.status}>
          <>
          <View style={s.energyLabel}><Icon name="flame" color={orea.calorie} size={20} /><Text style={[note, { fontSize: 13 }]}>{meal?.nutrition ? '估算热量' : '识别状态'}</Text></View>
          <View style={s.energyValue}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" accessibilityLabel={missing ? '暂不可用' : view.headline ?? estimate.value} style={[view.headline === null && !missing ? s.value : s.unknown, { color: colors.ink }]}>
              {missing ? '暂不可用' : view.headline ?? (meal?.nutrition ? <>约 <NumberText value={meal.nutrition.kcal} /></> : estimate.value)}
            </Text>
            {meal?.nutrition && view.headline === null ? <Text style={[s.unit, { color: colors.muted }]}>{estimate.unit}</Text> : null}
          </View>
          </>
        </View>
        {meal?.nutrition ? <View style={[s.nutrients, fontScale > 1.3 && { flexDirection: 'column' }]}>
          {(['protein', 'fat', 'carbs'] as const).map((key, i) => <View key={key} style={[s.nutrient, i > 0 && fontScale <= 1.3 && s.nutrientDivider]}>
            <View style={s.nutrientLabel}><View style={[s.nutrientDot, { backgroundColor: [orea.protein, orea.fat, orea.carbs][i] }]} /><Text style={[note, { fontSize: 12 }]}>{['蛋白质', '脂肪', '碳水'][i]}</Text></View>
            <NumberText value={meal.nutrition![key]} decimals={1} style={[s.nutrientValue, { color: colors.ink }]}><Text style={[s.nutrientUnit, { color: colors.muted }]}> g</Text></NumberText>
          </View>)}
        </View> : null}
        {meal?.nutrition ? <Text style={note}>AI 估算，实际摄入可能随份量和做法变化。</Text> : null}
        {(portionWarning || unestimated.length > 0) && view.kind !== 'recognized_unestimated' ? <Text style={note}>
          {unestimated.length > 0
            ? '部分食物缺少可靠的份量、个人摄入或营养依据，暂未计入。' : snapshotFoods.some(food => food.whole_dish) ? '整道菜的营养为粗略估算，可按实际摄入调整。' : '部分食物的份量或营养依据有限，结果为粗略估算。'}
        </Text> : null}
        {portionWarning && meal?.nutrition && Math.round(meal.nutrition.high) > Math.round(meal.nutrition.low)
          ? <Text style={note}>已计入食物约 {Math.round(meal.nutrition.low)}–{Math.round(meal.nutrition.high)} kcal</Text> : null}
        <View style={s.details}>
          {missing || completedDetail || separatedAppend ? null : <View accessible accessibilityLabel={`${view.photo}，${view.ai}`} style={s.statusLine}>
            <View style={[s.statusBadge, { backgroundColor: view.counted ? '#EAF8F0' : orea.surfaceRaised }]}><View style={[s.statusDot, { backgroundColor: view.counted ? orea.sage : orea.blue }]} /><Text style={[note, { fontSize: 12, color: view.counted ? '#23774B' : colors.muted }]}>{view.ai}</Text></View>
            <Text style={[note, { fontSize: 12 }]}>{view.photo}</Text>
          </View>}
          {busy ? <ActivityIndicator size="small" color={colors.ink} accessibilityLabel="正在处理" />
            : !completedDetail && !separatedAppend && (processing || (jobInFlight && !awaitingConsent)) ? <View accessible accessibilityRole="progressbar" accessibilityLabel={jobState === 'processing' ? '正在识别餐食' : '等待识别'} accessibilityLiveRegion="polite">
              <StepProgress steps={recognitionSteps(jobState)} progress={jobState === 'processing' ? 0.5 : 0.25} />
            </View> : null}
          {refreshingError ? <Text accessibilityLiveRegion="polite" style={note}>读取更新失败，以下为上次读取结果</Text> : null}
          {view.kind === 'needs_rerecognition' || view.kind === 'estimated' ? <Text style={[s.mealName, { color: colors.ink }]}>{title}</Text> : null}
          <Text accessibilityRole="header" style={[body, {fontWeight:'700'}]}>食物列表</Text>
          {view.kind === 'unreliable' && recognition?.food_items.length ? <Text style={note}>以下只是可能的线索，图片不够可靠，不计入今日估算。</Text> : null}
          {onChangeIntake && snapshotFoods.some(food => food.id) ? <Text style={note}>1 份指照片中的整道菜。</Text> : null}
          {ratioWarnings.length ? <Text accessibilityRole="alert" style={note}>重新识别后，{ratioWarningNames}无法安全匹配原比例，已重置为 1 份，请确认。</Text> : null}
          {intakeError ? <Text accessibilityRole="alert" style={note}>{intakeError}</Text> : null}
          {displayFoods?.length ? <View style={s.foodList}>{displayFoods.map((food, i) => <View key={'id' in food && food.id ? food.id : `${food.display_name}-${i}`}
            style={[s.portionRow, i < displayFoods.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.rule }]}>
            <View style={[s.food, { paddingVertical: 0, flexWrap: 'wrap', gap: 8 }]}>
              <View style={[s.foodMain, { flexShrink: 1 }]}>
                <Text style={[s.foodName, { color: colors.ink }]}>{displayFoodName(food.display_name)}</Text>
                {typeof food.estimated_portion_g !== 'number' ? null : <Text style={[s.foodMeta, { color: colors.muted }]}>约 {Math.round(food.estimated_portion_g)} g</Text>}
              </View>
              {food.kcal === null ? null : <Text style={[s.foodKcal, { color: colors.ink, fontVariant: ['tabular-nums'] }]}>{Math.round(food.kcal)}<Text style={[s.foodUnit, { color: colors.muted }]}> kcal</Text></Text>}
            </View>
            {'id' in food && food.id && onChangeIntake ? <View accessibilityRole="radiogroup" accessibilityLabel={`${displayFoodName(food.display_name)}摄入比例`}
              style={s.portionGroup}>
              {INTAKE_PORTIONS.map(option => {
                const selected = (food.intake_ratio ?? 1) === option.value;
                return <Pressable key={option.value} accessibilityRole="radio" accessibilityLabel={`${displayFoodName(food.display_name)} ${option.label}`}
                  accessibilityState={{ checked: selected, disabled: savingIntake }} disabled={savingIntake}
                  onPress={() => { if (!selected && food.id) void changeIntake(food.id, option.value); }}
                  style={s.portionOption}>
                  {({ pressed }) => <View style={[s.portionChip, {
                    borderColor: selected ? orea.action : orea.control,
                    backgroundColor: pressed ? colors.pressed : selected ? orea.surfaceRaised : colors.surface,
                  }]}>
                    <Text style={[s.portionLabel, { color: selected ? orea.action : colors.ink }]}>{option.label}</Text>
                  </View>}
                </Pressable>;
              })}
            </View> : null}
          </View>)}</View> : !unestimated.length && !failed ? <Text style={body}>{missing ? '记录不可用' : '食物线索尚未生成'}</Text> : null}
          {unestimated.length ? <View style={s.foodList}>{unestimated.map(food => <View key={food.portion.group}
            style={s.food}>
            <View style={[s.foodMain, { flex: 1 }]}>
              <Text style={[s.foodName, { color: colors.ink }]}>{displayFoodName(food.display_name)}</Text>
              {food.visual_evidence || food.preparation ? <Text style={note}>{[food.preparation, food.visual_evidence].filter(Boolean).join(' · ')}</Text> : null}
              <Text style={note}>{food.exclusion_reason || (food.portion.scope === 'shared' ? '共享餐食，个人摄入不明' : food.portion.basis || '缺少可靠的份量或摄入依据')}</Text>
            </View>
            <Text style={[s.foodMeta, { color: colors.muted }]}>营养未估算</Text>
          </View>)}</View> : null}
          {(displayFoods?.length || unestimated.length) && photoUsable ? <Pressable accessibilityRole="button" accessibilityLabel="不对？补充说明" hitSlop={4} onPress={() => { if (changeBlock) { setActionError(changeBlock); return; } setCorrectionError(null); setCorrectionVisible(true); }}
            style={({ pressed }) => [s.correctionLink, pressed && { backgroundColor: colors.pressed }]}>
            <Icon name="pencil" color={orea.action} size={16} /><Text style={s.correctionText}>不对？补充说明</Text>
          </Pressable> : null}
          {missing ? <Text style={note}>记录可能已被删除</Text> : failed && !separatedAppend ? <Text style={note}>{errorCopy(record?.last_error_class)} · {view.detail}</Text>
            : ['processing', 'needs_rerecognition', 'recognized_unestimated', 'unreliable', 'no_food', 'invalid', 'queued', 'no_key', 'paused', 'retry_wait'].includes(view.kind)
              && !(view.kind === 'processing' && (completedDetail || separatedAppend))
              ? <Text style={note}>{view.detail}</Text> : null}
          {!completedDetail && !separatedAppend && record && ['queued', 'retry_wait'].includes(record.job_state) ? <Text style={[note, s.center]}>{record.consent_state === 'delivery_uncertain'
            ? '上次请求可能已送达，继续识别可能重复收费，请重新确认。'
            : record.consent_state !== 'granted' || !consentMatches ? '这张照片尚未确认当前 Key 的费用，不会自动发送。'
              : record.remaining_requests === 0 ? '已用完允许的请求次数，请重新确认。' : '已确认费用，等待符合条件时识别。'}</Text> : null}
          {!separatedAppend && awaitingConsent && presentation === 'detail' ? hasKey && !pauseReason
            ? <PillButton variant="primary" icon="retry" label="确认费用并识别" disabled={busy || running} busy={busy} onPress={() => { setActionError(null); openFee('retry'); }} />
            : hasKey !== null ? <PillButton label="去设置 AI Key" onPress={onAiKey} /> : null : null}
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
                <Icon name={replacementSelection.removedFoodIds.includes(food.id) ? 'check' : 'plus'} color={orea.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {Math.round(food.kcal_est * (food.intake_ratio ?? 1))} kcal</Text>
              </Pressable>)}
              <Text style={body}>将加入的新食物</Text>
              {replacement.foods.map((food, index) => <Pressable key={index} accessibilityRole="checkbox" accessibilityLabel={`加入${displayFoodName(food.display_name)}，${food.kcal} kcal`}
                accessibilityState={{ checked: replacementSelection.selectedIndices.includes(index), disabled: busy }} disabled={busy}
                onPress={() => setReplacementSelection({ ...replacementSelection, selectedIndices: replacementSelection.selectedIndices.includes(index) ? replacementSelection.selectedIndices.filter(i => i !== index) : [...replacementSelection.selectedIndices, index] })}
                style={[s.menuRow, { borderColor: colors.rule }]}>
                <Icon name={replacementSelection.selectedIndices.includes(index) ? 'check' : 'plus'} color={orea.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {food.kcal} kcal</Text>
              </Pressable>)}
              <Text accessibilityLiveRegion="polite" style={note}>确认后 {replacementSelection.selectedIndices.length ? replacement.oldFoods.length - replacementSelection.removedFoodIds.length + replacementSelection.selectedIndices.length : replacement.oldFoods.length} 项食物；热量变化 {replacementSelection.selectedIndices.length ? Math.round(replacement.foods.reduce((n, f, i) => n + (replacementSelection.selectedIndices.includes(i) ? f.kcal ?? 0 : 0), 0) - replacement.oldFoods.reduce((n, f) => n + (replacementSelection.removedFoodIds.includes(f.id) ? f.kcal_est * (f.intake_ratio ?? 1) : 0), 0)) : 0} kcal</Text>
            </> : null}
            {replacement.error ? <Text style={note}>纠正识别失败，沿用原结果。{replacement.error}</Text> : null}
            {replacement.foods?.length ? <PillButton label="确认纠正" variant="primary" busy={busy} onPress={() => { if (!replacementSelection.selectedIndices.length) setConfirm('photoOnly'); else void resolveReplacement(true); }} />
              : <PillButton label={hasKey && !pauseReason ? '重新识别所选照片' : '去设置 AI Key'} disabled={replacement.state === 'processing' || (replacement.state === 'retry_wait' && consentMatches && record?.consent_state === 'granted' && !!record.remaining_requests)} busy={busy}
                onPress={() => { if (hasKey && !pauseReason) openFee('retry'); else onAiKey(); }} />}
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
              <Icon name={selectedFoods.includes(index) ? 'check' : 'plus'} color={orea.blue} size={20} /><Text style={body}>{displayFoodName(food.display_name)} · {food.kcal} kcal</Text>
            </Pressable>)}
            <PillButton label="确认新增食物" variant="primary" disabled={!selectedFoods.length} busy={busy} onPress={() => { void resolveFoods(selectedFoods); }} />
            <PillButton label="全部放弃" busy={busy} onPress={() => { void resolveFoods([]); }} />
          </View> : null}
          {when ? <Text style={note}>{when}</Text> : null}
          {actionError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{actionError}</Text> : null}
          {presentation === 'result' && hasFoods ? <View testID="result-meal-type" style={{ gap: 10 }}>
            <Text style={[body, { fontWeight: '700' }]}>餐次</Text>
            <MealTypeChips value={slot} onChange={setSelectedSlot} disabled={busy} />
          </View> : null}
        </View>
        <View style={s.actions}>
          <Pressable testID="result-action" accessibilityRole="button" accessibilityLabel={primary.label} accessibilityHint={primary.text ? undefined : '保存餐次并返回'}
            accessibilityState={{ disabled: primaryDisabled }} disabled={primaryDisabled} onPress={primary.run}
            style={({ pressed }) => [s.actionButton, s.primaryAction, { opacity: primaryDisabled ? 0.45 : pressed ? 0.7 : 1 }]}>
            <Icon name={primary.icon} size={20} color="#FFFFFF" /><Text style={s.primaryActionText}>{primary.text ?? '完成记录'}</Text>
          </Pressable>
        </View>
        {presentation === 'result' && onAppend && !missing && hasEvidence ? <View testID="result-append-row" style={s.actions}>
          <PillButton icon="camera" label="添加照片" onPress={startAppend} style={s.actionButton} />
        </View> : null}
        {presentation === 'detail' && hasEvidence && (changeBlock || photoCount >= 5) ? <Text style={[note, s.center]}>{changeBlock ?? '每餐最多 5 张照片'}</Text> : null}
        {failed && action === 'retry' ? <Text style={[note, s.center]}>重试可能产生调用费用</Text> : null}
      </Card>
    </ScrollView>
    <Sheet visible={correctionVisible} title="告诉 AI 这是什么" onClose={() => { if (!busy) setCorrectionVisible(false); }} opaque keyboardAware footer={<PillButton variant="primary" label="重新识别" disabled={!description.trim() || running} disabledOpacity={0.82} busy={busy || running}
          onPress={() => { setCorrectionVisible(false); openFee('correction'); }} />}>
      <View style={s.correctionBody}>
        {photoList.length > 1 ? <View style={s.chips}>{photoList.map((p, i) => <PillButton key={p.id} label={`照片 ${i + 1}${i === currentIndex ? '（已选）' : ''}`} onPress={() => setPhotoIndex(i)} />)}<Text style={note}>只发送选中的这一张照片，预览后确认局部更新。</Text></View> : null}
        <View style={s.chips}>
          {displayFoods?.map((food, index) => <Pressable key={`${food.display_name}-${index}`} accessibilityRole="button"
            accessibilityLabel={`把${displayFoodName(food.display_name)}带入补充说明`} onPress={() => {
              correctionTouched.current = true; setDescription(food.display_name);
              later(() => correctionInput.current?.focus(), reduceMotion ? 0 : 120);
            }} style={({ pressed }) => [s.foodChip, { backgroundColor: pressed ? orea.surfaceRaised : '#FFFFFF', borderColor: orea.control }]}>
            <Text style={{ color: colors.ink, fontSize: 14 }}>{displayFoodName(food.display_name)}</Text>
          </Pressable>)}
        </View>
        <TextInput ref={correctionInput} testID="correction-input" value={description} onChangeText={(value) => {
          correctionTouched.current = true; setDescription(value); setCorrectionError(null);
        }} multiline maxLength={1000} textAlignVertical="top" placeholder="例如：一碗螺蛳粉，一碗冰豆花"
          placeholderTextColor="#8491A4" accessibilityLabel="补充食物说明"
          style={[s.descriptionInput, { color: colors.ink, borderColor: colors.rule }]} />
        {correctionError ? <Text accessibilityRole="alert" style={[note, { color: colors.error }]}>{correctionError}</Text> : null}

      </View>
    </Sheet>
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
    <Sheet visible={menu} title="餐食操作" onClose={() => setMenu(false)}>
      <View style={s.menuGroup}>
        {presentation === 'detail' && edit && !missing ? <>
          {menuRow('修改日期', 'calendar', () => openEditor('date'))}
          {menuRow('修改餐次', 'meal', () => openEditor('type'))}
          <View style={[s.menuDivider, { backgroundColor: colors.rule }]} />
        </> : null}
        {menuRow('删除这条记录', 'trash', () => { setActionError(null); setConfirm('delete'); }, { danger: true })}
      </View>
    </Sheet>
    <ConfirmDialog error={actionError} visible={confirm === 'delete' || confirm === 'deleteUnapproved'} title="删除这条饮食记录？" busy={busy} destructive cancelLabel="保留" confirmLabel="删除"
      onCancel={() => setConfirm(null)} onConfirm={doDelete}
      paragraphs={confirm === 'deleteUnapproved' ? ['这张照片和本次排队任务会被删除，不会发送 AI 请求。删除后不能撤销。'] : [
        `这一餐的 ${photoCount} 张照片、识别结果和食物明细会一起删除。${jobInFlight ? '' : '今日估算会重新计算。'}`,
        jobInFlight && '这一餐正在识别。删除后，App 不再接收、也不使用结果。已发给 DeepSeek 的请求仍可能执行并收费。',
        '删除后不能撤销。已经发给 DeepSeek 的照片，App 收不回来。',
      ]} />
    <ConfirmDialog error={actionError} visible={confirm === 'retry'} title="重新识别这份餐食？" busy={busy} cancelLabel="暂不重试" confirmLabel="重新识别"
      onCancel={closeFee} onConfirm={doRetry}
      paragraphs={[`${replacement ? '只发送选中的这一张照片和本次说明给 DeepSeek。' : record?.idempotency_key?.startsWith(APPEND_PREFIX) ? '只发送新添加的照片给 DeepSeek。' : '仅发送这一餐的 1 张照片给 DeepSeek。'}${retryNotice}`, '如果之前的请求已送达但未收到结果，再次发送可能重复收费。', '选「暂不重试」不会保存授权，也不会发出请求。']} />
    <ConfirmDialog error={actionError} visible={confirm === 'correction'} title="重新识别？" busy={busy} cancelLabel="返回修改" confirmLabel="确认并发送"
      onCancel={() => { closeFee(); setCorrectionVisible(true); }} onConfirm={doCorrect}
      paragraphs={[`只发送选中的这一张照片和本次补充说明给 DeepSeek。${retryNotice}`]} />
    <Sheet visible={appendSource} title="添加照片" onClose={() => setAppendSource(false)}>
      <PillButton label="拍照添加" onPress={() => { setAppendSource(false); onAppend?.('camera'); }} />
      <PillButton label="从相册选择" onPress={() => { setAppendSource(false); onAppend?.('library'); }} />
    </Sheet>
    <ConfirmDialog error={actionError} visible={confirm === 'photoOnly'} title="保留原食物？" busy={busy} cancelLabel="返回预览" confirmLabel="确认保留原食物"
      paragraphs={['食物和营养估算未更新。所有旧食物都会保留，不加入新食物。']} onCancel={() => setConfirm(null)} onConfirm={() => { void resolveReplacement(true, true); }} />
    <Modal visible={original} animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={() => setOriginal(false)}>
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: inset.top, paddingBottom: inset.bottom }}>
        <View style={{ paddingHorizontal: 20 }}><SurfaceIconButton icon="close" label="关闭完整照片" onPress={() => setOriginal(false)} /></View>
        {photoUsable ? <Image onError={markBroken} source={{ uri: photoUri }} resizeMode="contain" style={{ flex: 1 }} accessibilityLabel="完整餐食照片，未裁切" /> : <Text style={note}>照片不可用</Text>}
        {photoList.length > 1 ? <View style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
          <PillButton label="上一张" disabled={currentIndex === 0} onPress={() => setPhotoIndex(currentIndex - 1)} />
          <Text style={note}>第 {currentIndex + 1}/{photoList.length} 张</Text>
          <PillButton label="下一张" disabled={currentIndex === photoList.length - 1} onPress={() => setPhotoIndex(currentIndex + 1)} />
        </View> : null}
        {when ? <Text style={[note, s.center, { padding: 12 }]}>{when}</Text> : null}
      </View>
    </Modal>
  </View>;
}
/**
 * 识别进度：已保存 → 排队 → 识别 → 完成。只按任务状态走，不估时间。
 * retry_wait 表示上次失败、等着重试，仍停在排队这一步。
 */
export function recognitionSteps(jobState: string | null): ProgressStep[] {
  const running = jobState === 'processing';
  return [
    { key: 'saved', label: '照片已保存', state: 'done' },
    { key: 'queued', label: '排队等待', note: jobState === 'retry_wait' ? '稍后重试' : undefined, state: running ? 'done' : 'active' },
    { key: 'ai', label: 'AI 识别', state: running ? 'active' : 'pending' },
    { key: 'done', label: '完成', state: 'pending' },
  ];
}

/** 多张照片：主图左右滑动吸附，下方圆点跟着走；点缩略图也会滑到那一张。 */
function PhotoPager({ photos, index, onIndex, broken, onBroken, onOpen, minHeight }: {
  photos: { id: string; uri: string; available: boolean }[]; index: number; onIndex: (index: number) => void;
  broken: Record<string, boolean>; onBroken: (id: string) => void; onOpen: () => void; minHeight: number;
}) {
  const { colors, reduceMotion } = useMoonlight();
  const { width: windowWidth } = useWindowDimensions();
  // 先按屏宽减左右边距估一个宽度，布局量到真实宽度后再换。
  const [width, setWidth] = useState(() => Math.max(1, windowWidth - 40));
  const [scrollX] = useState(() => new Animated.Value(0));
  const scroller = useRef<ComponentRef<typeof ScrollView> | null>(null);
  useEffect(() => { if (width > 0) scroller.current?.scrollTo({ x: index * width, animated: !reduceMotion }); }, [index, width, reduceMotion]);
  return <View onLayout={e => { const w = e.nativeEvent.layout.width; if (w > 0 && Math.abs(w - width) > 0.5) setWidth(w); }} style={[s.photo, { backgroundColor: orea.surfaceRaised, minHeight }]}>
    {width > 0 ? <Animated.ScrollView ref={scroller} horizontal pagingEnabled showsHorizontalScrollIndicator={false} style={StyleSheet.absoluteFill}
      contentOffset={{ x: index * width, y: 0 }} scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
      onMomentumScrollEnd={e => { const next = Math.round(e.nativeEvent.contentOffset.x / width); if (next !== index) onIndex(Math.max(0, Math.min(photos.length - 1, next))); }}>
      {photos.map((photo, i) => { const usable = photo.available && !!photo.uri && !broken[photo.id]; const current = i === index;
        return <Pressable key={photo.id} accessibilityRole="button" importantForAccessibility={current ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!current}
          accessibilityLabel={current ? usable ? '查看完整餐食照片' : '照片不可用' : usable ? `查看第 ${i + 1} 张完整照片` : `第 ${i + 1} 张照片不可用`}
          disabled={!usable} onPress={onOpen} style={{ width, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          {usable ? <Image source={{ uri: photo.uri }} onError={() => onBroken(photo.id)} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityLabel={current ? '本机餐食照片' : `第 ${i + 1} 张餐食照片`} />
            : <><View style={s.photoPlaceholderIcon}><Icon name="photo" color={orea.blue} size={32} /></View><Text style={{ color: colors.muted, fontSize: 14 }}>照片不可用</Text></>}
        </Pressable>; })}
    </Animated.ScrollView> : null}
    {width > 0 ? <View pointerEvents="none" style={s.dots}>
      {photos.map((photo, i) => <Animated.View key={photo.id} style={[s.dot, {
        opacity: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [0.5, 1, 0.5], extrapolate: 'clamp' }),
        transform: [{ scaleX: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [1, 2.4, 1], extrapolate: 'clamp' }) }],
      }]} />)}
    </View> : null}
  </View>;
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 20 },
  pageTitle: { flexShrink: 1, fontSize: 21, lineHeight: 30, fontWeight: '700' },
  photo: { marginHorizontal: 20, marginBottom: 0, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', gap: 12 },
  dots: { position: 'absolute', bottom: 14, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#FFFFFF', boxShadow: '0px 1px 3px rgba(23,36,59,0.25)' },
  photoPlaceholderIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  photoHint: { position: 'absolute', right: 14, bottom: 14, borderRadius: 18, overflow: 'hidden' }, photoHintSurface: { borderRadius: 18, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 5, gap: 6 },
  panel: { padding: 20, marginHorizontal: 20, marginTop: 14, gap: 18 },
  status: { gap: 10, paddingTop: 2 }, statusLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 4 },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3 }, statusDot: { width: 6, height: 6, borderRadius: 3 },
  mealName: { fontSize: 21, lineHeight: 30, fontWeight: '700', marginTop: 2 }, energyLabel: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
  portionRow: { paddingVertical: 10, gap: 2 },
  portionGroup: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'flex-start', gap: 6 },
  portionOption: { minWidth: 54, minHeight: 48, justifyContent: 'center' },
  portionChip: { minHeight: 32, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 4, justifyContent: 'center' },
  portionLabel: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  energyValue: { flexDirection: 'row', alignItems: 'baseline', gap: 7, flexWrap: 'wrap' }, value: { fontSize: 43, lineHeight: 54, fontWeight: '800', fontVariant: ['tabular-nums'], letterSpacing: -0.5 }, unit: { fontSize: 19.35, fontWeight: '600' }, unknown: { fontSize: 28, lineHeight: 38, fontWeight: '700' },
  nutrients: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: orea.border, paddingTop: 18, gap: 10 }, nutrient: { flex: 1, gap: 6 }, nutrientDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: orea.border, paddingLeft: 12 },
  nutrientLabel: { flexDirection: 'row', gap: 5, alignItems: 'center' }, nutrientDot: { width: 7, height: 7, borderRadius: 4 }, nutrientValue: { fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums'] }, nutrientUnit: { fontSize: 10.35, fontWeight: '600', fontFamily: 'System', letterSpacing: 0 },
  // 主按钮与全站胶囊同形：52 高、完整圆角，图标 20 比字小。
  center: { textAlign: 'center' }, actions: { flexDirection: 'row', gap: 12 }, actionButton: { flex: 1, minHeight: 52, borderRadius: 26, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 12 }, primaryAction: { backgroundColor: orea.text }, primaryActionText: { color: '#FFFFFF', fontSize: 16, lineHeight: 22, fontWeight: '600', flexShrink: 1 },
  details: { gap: 16 }, menuRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  foodList: { marginTop: -4 }, food: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, foodMain: { flex: 1, gap: 2 },
  foodName: { fontSize: 15, lineHeight: 22, fontWeight: '600' }, foodMeta: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  foodKcal: { fontSize: 15, lineHeight: 22, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'right' }, foodUnit: { fontSize: 12, fontWeight: '600' },
  menuGroup: { marginHorizontal: -8 }, menuItem: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 8, borderRadius: 14 },
  menuLabel: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '500' }, menuDivider: { height: StyleSheet.hairlineWidth, marginVertical: 6, marginHorizontal: 8 },
  // 「不对？补充说明」：淡底小胶囊，不再是带下划线的网页链接；40 高 + 4 外扩 = 48 触控。
  correctionLink: { flexDirection: 'row', minHeight: 40, alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 14, borderRadius: 18, backgroundColor: orea.surfaceRaised }, correctionText: { color: orea.action, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  correctionBody: { gap: 16 }, chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, foodChip: { minHeight: 36, justifyContent: 'center', borderWidth: 1, borderRadius: 18, paddingHorizontal: 14 },
  descriptionInput: { minHeight: 96, maxHeight: 160, borderWidth: 1, borderRadius: 16, backgroundColor: '#FFFFFF', paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, lineHeight: 24 },
});
