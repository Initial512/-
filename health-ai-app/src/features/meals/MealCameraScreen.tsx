import type { MealDetailView } from '../../application/mealDetail.ts';
import * as MediaLibrary from 'expo-media-library';
import { readAlbumThumbnail } from './albumThumbnail.ts';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Image, Linking, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { Icon } from '../../ui/moonlight/Icon.tsx';
import { PillButton } from '../../ui/moonlight/Page.tsx';
import { Sheet } from '../../ui/moonlight/Sheet.tsx';
import { colors } from '../../ui/oura/index.tsx';
import { AnimatedCheck, PulseDot } from '../../ui/oura/premium/index.ts';
import { useMoonlight } from '../../ui/moonlight/theme.tsx';
import { cameraPermissionState } from './cameraPolicy.ts';
import { RecognitionProgressScreen } from './RecognitionProgressScreen.tsx';
import { getCameraFrameLayout } from './cameraLayout.ts';


const albumPorts = {
  permission: () => MediaLibrary.getPermissionsAsync(false, ['photo']),
  request: () => MediaLibrary.requestPermissionsAsync(false, ['photo']),
  latest: async () => {
    const assets = await new MediaLibrary.Query().eq(MediaLibrary.AssetField.MEDIA_TYPE, MediaLibrary.MediaType.IMAGE)
      .orderBy({key: MediaLibrary.AssetField.CREATION_TIME, ascending: false}).limit(1).exe();
    return assets[0] ? assets[0].getUri() : null;
  },
};

export type CameraAsset = {uri: string; width?: number; height?: number; fileId?: string; capturedAtUtc?: number; exif?: {DateTimeOriginal?: unknown; OffsetTimeOriginal?: unknown} | null};
export type CameraPhotoPort = {
  capture: (view: Pick<CameraView, 'takePictureAsync'>, isActive: () => boolean) => Promise<CameraAsset | undefined>;
  release: (asset: CameraAsset) => Promise<void>;
};
export type CameraStage = 'capture' | 'review' | 'saving' | 'recognizing' | 'saved_no_key';

/** Production camera shell. Camera/network/storage are provided by the existing application flow. */
export function MealCameraScreen({ appendMode = false, backfilledAt, retakeTo, uri, stage, hasKey, verified, message, source, recognitionDetail, paused = false, cameraPhotos, onCapture, onLibrary, onClose, onReturnHome, onCancelReview, onRecognize, onSaveLocal, onAiKey }: {
  recognitionDetail?: Pick<MealDetailView, 'record' | 'consentMatches' | 'meal'> | null; paused?: boolean;
  appendMode?: boolean; backfilledAt?: string; /** 重新拍摄时新记录将沿用的「原日期 原餐次」。 */ retakeTo?: string;
  uri: string | null; stage: CameraStage; hasKey: boolean | null; verified: boolean; message: string | null; source: 'camera' | 'library';
  cameraPhotos: CameraPhotoPort;
  onCapture: (asset: CameraAsset) => void; onLibrary: () => void; onClose: () => void; onReturnHome?: () => void; onCancelReview: () => void; onRecognize: () => void;
  /** Key 未验证 / 已暂停 / 状态不可用时，只把照片存进本机，不建费用授权。 */ onSaveLocal?: () => void; onAiKey: () => void;
}) {
  const { reduceMotion } = useMoonlight();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [torch, setTorch] = useState(false);
  const [cameraRequestSettled, setCameraRequestSettled] = useState(false);
  const [albumUri, setAlbumUri] = useState<string | null>(null);
  const albumRequest = useRef<Promise<string | null> | null>(null);
  const albumAsked = useRef(false);
  const state = cameraPermissionState(permission);
  // 进相机页只读已有的相册权限，不弹窗：此刻用户只想拍照。
  useEffect(() => {
    if (Platform.OS === 'web' || (!uri && (state === 'loading' || state === 'request') && !cameraRequestSettled)) return;
    let active = true;
    albumRequest.current ??= readAlbumThumbnail(albumPorts);
    void albumRequest.current.then(uri => {if (active) setAlbumUri(uri);});
    return () => {active = false;};
  }, [state, cameraRequestSettled, uri]);
  /** 用户点相册按钮时才申请相册权限（每次进入相机页最多一次），之后照常打开系统选图。 */
  const openLibrary = async () => {
    if (Platform.OS !== 'android' && Platform.OS !== 'web' && !albumUri && !albumAsked.current) {
      albumAsked.current = true;
      const latest = await readAlbumThumbnail(albumPorts, true);
      if (mounted.current) setAlbumUri(latest);
    }
    onLibrary();
  };
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const camera = useRef<CameraView>(null);
  const requested = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
  useEffect(() => {
    if (!uri && state === 'request' && !requested.current && Platform.OS !== 'web') { requested.current = true; void requestPermission().catch(() => setCameraError(true)).finally(() => setCameraRequestSettled(true)); }
  }, [state, requestPermission, uri]);
  useEffect(() => { const sub = AppState.addEventListener('change', next => {setForeground(next === 'active'); setCameraReady(false); if (next === 'active') {setCameraError(false); void getPermission().catch(() => setCameraError(true));}}); return () => sub.remove(); }, [getPermission]);
  const take = async () => {
    if (!cameraReady || capturing || !camera.current) return;
    setCapturing(true);
    const view = camera.current;
    try {
      const asset = await cameraPhotos.capture(view, () => mounted.current && camera.current === view);
      if (!asset) return;
      if (!mounted.current) {
        await cameraPhotos.release(asset);
        return;
      }
      try {
        onCapture(asset);
      } catch (error) {
        await cameraPhotos.release(asset);
        throw error;
      }
    } catch {
      if (mounted.current) setCameraError(true);
    } finally {
      if (mounted.current) setCapturing(false);
    }
  };
  const unavailable = cameraError || state !== 'ready';
  const busy = capturing || stage === 'saving';
  const close = () => { if (!busy) onClose(); };
  if (stage === 'recognizing') {
    const returnHome = onReturnHome ?? onClose;
    return <Modal visible animationType="none" onRequestClose={returnHome} statusBarTranslucent>
      <StatusBar style="dark" />
      <RecognitionProgressScreen title="正在识别" photoUri={uri} photoLabel="本次选择的餐食照片"
        recognition={{ jobState: recognitionDetail?.record?.job_state, mealStatus: recognitionDetail?.record?.meal_status,
          consentState: recognitionDetail?.record?.consent_state, consentMatches: recognitionDetail?.consentMatches ?? false,
          remainingRequests: recognitionDetail?.record?.remaining_requests, hasKey, paused,
          counted: !!recognitionDetail?.meal?.nutrition }}
        placement={recognitionDetail?.record ? `${recognitionDetail.record.statistics_date} · ${recognitionDetail.record.meal_type ?? ''}` : undefined}
        returnLabel="返回首页" onReturn={returnHome} />
    </Modal>;
  }
  return <Modal visible animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={close} statusBarTranslucent>
    <StatusBar style="light" />
    <CameraPresentation albumUri={albumUri} uri={uri} stage={stage} message={message} unavailable={!uri && unavailable} permissionLoading={state === 'loading' && !cameraError} cameraError={cameraError} onRetry={() => { setCameraReady(false); setCameraError(false); setCameraAttempt(n => n + 1); }}
      interactionBusy={capturing} onClose={close} onLibrary={() => {if (!busy) void openLibrary();}} onTake={() => {void take();}} shutterDisabled={!cameraReady || capturing}
      torch={torch} onTorch={() => setTorch(v => !v)} onSettings={() => { void Linking.openSettings(); }}
      camera={!uri && !unavailable && foreground ? <CameraView key={cameraAttempt} ref={camera} style={StyleSheet.absoluteFill} facing="back" mode="picture" enableTorch={torch} onCameraReady={() => setCameraReady(true)} onMountError={() => setCameraError(true)} /> : null}
    />
    {stage === 'review' ? <Sheet visible title={appendMode ? '保存添加的照片' : verified ? '准备识别这一餐' : '先把照片存下来'} onClose={onCancelReview}>
      {backfilledAt ? <Text style={s.note}>时间已按你选择的 {backfilledAt} 记录。</Text> : retakeTo && source === 'library' ? <Text style={s.note}>将记录到 {retakeTo}。</Text> : source === 'library' && !appendMode ? <Text style={s.note}>优先使用照片拍摄时间，无法读取时使用导入时间。</Text> : null}
      <Text style={s.note}>{appendMode ? '照片保存到原来这一餐；只发送新添加的照片，保存后需单独确认费用。' : hasKey === null ? 'AI 状态不可用；照片未发送，之后需单独确认。' : !verified ? '当前 Key 未验证或识别已暂停；照片未发送。' : '发送这张照片给 DeepSeek；首次请求可能收费，最多自动重试两次，每次都可能收费。'}</Text>
      {message ? <Text accessibilityRole="alert" style={s.note}>{message}</Text> : null}
      {appendMode || verified ? <PillButton variant="primary" label={appendMode ? "保存照片" : "同意并识别"} onPress={onRecognize} />
        : onSaveLocal ? <PillButton variant="primary" label="只存本机" onPress={onSaveLocal} /> : null}
      <PillButton variant="text" label="取消" onPress={onCancelReview} />
    </Sheet> : null}
    <NoKeySheet visible={stage === 'saved_no_key'} onAiKey={onAiKey} onKeep={onClose} />
  </Modal>;
}

export function NoKeySheet({visible, onAiKey, onKeep}: {visible: boolean; onAiKey: () => void; onKeep: () => void}) {
  return <Sheet radius={24} visible={visible} title="照片已存好" onClose={onKeep}>
    <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}><AnimatedCheck play={visible} /><Text style={[s.note, {flex: 1}]}>照片保存在本机，尚未发送。</Text></View>
    <PillButton variant="primary" label="去设置" onPress={onAiKey} />
    <PillButton label="先存下来" onPress={onKeep} />
  </Sheet>;
}

/** Same renderable view used by the real camera and isolated web state captures. */
export function CameraPresentation({albumUri, uri, stage, message, unavailable, permissionLoading = false, cameraError = false, onRetry, camera, torch = false, onTorch, onSettings, onClose, onLibrary, onTake, shutterDisabled = false, interactionBusy = false}: {
  albumUri?: string | null; uri: string | null; stage: Exclude<CameraStage, 'recognizing'>; message?: string | null; unavailable: boolean; permissionLoading?: boolean; cameraError?: boolean; onRetry?: () => void; camera?: React.ReactNode; torch?: boolean;
  onTorch: () => void; onSettings: () => void; onClose: () => void; onLibrary: () => void; onTake: () => void; shutterDisabled?: boolean; interactionBusy?: boolean;
}) {
  const [brokenAlbumUri, setBrokenAlbumUri] = useState<string | null>(null);
  const [frameOrigin, setFrameOrigin] = useState<{x: number; y: number} | null>(null);
  const inset = useSafeAreaInsets();
  const {width, height} = useWindowDimensions();
  const {reduceMotion, numberFontLoaded} = useMoonlight();
  const [scan] = useState(() => new Animated.Value(0));
  const {size, captionGap} = getCameraFrameLayout(width, height);
  const radius = Math.min(20, size / 2);
  const roundedHole = frameOrigin ? `M${frameOrigin.x + radius} ${frameOrigin.y}H${frameOrigin.x + size - radius}Q${frameOrigin.x + size} ${frameOrigin.y} ${frameOrigin.x + size} ${frameOrigin.y + radius}V${frameOrigin.y + size - radius}Q${frameOrigin.x + size} ${frameOrigin.y + size} ${frameOrigin.x + size - radius} ${frameOrigin.y + size}H${frameOrigin.x + radius}Q${frameOrigin.x} ${frameOrigin.y + size} ${frameOrigin.x} ${frameOrigin.y + size - radius}V${frameOrigin.y + radius}Q${frameOrigin.x} ${frameOrigin.y} ${frameOrigin.x + radius} ${frameOrigin.y}Z` : null;
  const maskPath = roundedHole ? `M0 0H${width}V${height}H0Z ${roundedHole}` : null;
  const busy = interactionBusy || stage === 'saving';
  const locked = busy || stage === 'saved_no_key';
  useEffect(() => {
    scan.setValue(0);
    if (reduceMotion || unavailable) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(scan, {toValue: 1, duration: 1800, useNativeDriver: true}), Animated.timing(scan, {toValue: 0, duration: 1800, useNativeDriver: true})]));
    loop.start(); return () => loop.stop();
  }, [scan, reduceMotion, unavailable]);
  return <View style={s.root}>
    {camera}
    <View style={[s.top, {top: inset.top + 16}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭相机" disabled={busy} onPress={onClose} style={s.round}><Icon name="close" color="#FFFFFF" size={22} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={torch ? '关闭闪光灯' : '打开闪光灯'} accessibilityState={{selected:torch, disabled: unavailable || !!uri}} disabled={unavailable || !!uri} onPress={onTorch} style={s.round}><Icon name="flash" color={torch ? '#F5A524' : '#FFFFFF'} size={22} /></Pressable>
    </View>
    {unavailable ? <View style={s.permission}>
      <View style={s.permissionIcon}><Icon name="camera" color={colors.blue} size={38} /></View>
      <Text accessibilityRole="header" style={s.permissionTitle}>{cameraError ? '相机启动失败' : permissionLoading ? '正在打开相机' : '让这一餐，留在记录里'}</Text>
      <Text style={s.permissionCopy}>{cameraError ? '暂时无法启动相机，请重试，或从相册选择照片。' : permissionLoading ? '正在读取相机权限…' : '需要相机权限来拍下食物。\n也可以直接从相册选择一张照片。'}</Text>
      <View style={s.permissionActions}><PillButton variant="primary" label={cameraError ? "重试相机" : "去开启"} onPress={cameraError ? () => onRetry?.() : onSettings} disabled={permissionLoading} /><PillButton label="从相册选择" onPress={onLibrary} /></View>
    </View> : <View pointerEvents="none" style={s.finder}>
      {maskPath ? <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Path d={maskPath} fill="#000000" fillOpacity={0.4} fillRule="evenodd" />
      </Svg> : null}
      <View style={s.scanColumn} onLayout={event => {
        const {x, y} = event.nativeEvent.layout;
        setFrameOrigin(current => current?.x === x && current.y === y ? current : {x, y});
      }}>
        <View testID="camera-scan-frame" style={[s.frame, {width:size,height:size}]}>
          {uri ? <Image source={{uri}} resizeMode="cover" style={[StyleSheet.absoluteFill,{borderRadius:20}]} accessibilityLabel="本次选择的餐食照片" /> : null}
          {[s.cornerTL,s.cornerTR,s.cornerBL,s.cornerBR].map((corner,i) => <View key={i} style={[s.corner,corner]} />)}
          <Animated.View style={{position:'absolute',left:4,right:4,height:4,transform:[{translateY:scan.interpolate({inputRange:[0,1],outputRange:[20,size-24]})}]}}>
            <Svg width="100%" height={4}><Defs><LinearGradient id="camera-scan" x1="0" x2="1"><Stop offset="0" stopColor={colors.blue} stopOpacity={0}/><Stop offset=".5" stopColor={colors.blue}/><Stop offset="1" stopColor={colors.blue} stopOpacity={0}/></LinearGradient></Defs><Rect width="100%" height={4} fill="url(#camera-scan)" /></Svg>
          </Animated.View>
        </View>
        <View testID="camera-scan-caption" style={[s.scanCaption,{marginTop:captionGap}]}>{busy ? <PulseDot color="#FFFFFF" size={8} /> : null}<Text accessibilityLiveRegion="polite" style={[s.caption,{fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined}]}>{stage === 'saving' ? '正在保存照片' : uri ? '照片已就绪' : '把食物放在框内'}</Text></View>
      </View>
    </View>}
    {message && stage !== 'review' ? <Text accessibilityRole="alert" style={s.error}>{message}</Text> : null}
    {!unavailable ? <View testID="camera-shutter-area" style={[s.bottom,{bottom:inset.bottom+36}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="拍下这一餐" accessibilityState={{disabled:shutterDisabled || !!uri}} disabled={shutterDisabled || !!uri} onPress={onTake} style={s.shutterOuter}><View style={s.shutter}/></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="从相册选择" disabled={locked} onPress={onLibrary} style={s.album}><AlbumThumbnail uri={brokenAlbumUri === albumUri ? null : albumUri} onError={() => setBrokenAlbumUri(albumUri ?? null)} /></Pressable>
    </View> : null}
  </View>;
}
function AlbumThumbnail({uri, onError}: {uri?: string | null; onError: () => void}) {
  return uri ? <Image source={{uri}} onError={onError} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="最近一张可访问的照片" /> : <Icon name="library" color="#FFFFFF" size={26}/>;
}
const s=StyleSheet.create({
  root:{flex:1,backgroundColor:'#000000',overflow:'hidden'},top:{position:'absolute',left:20,right:20,flexDirection:'row',justifyContent:'space-between',zIndex:2},round:{width:44,height:44,borderRadius:22,backgroundColor:'rgba(0,0,0,0.5)',alignItems:'center',justifyContent:'center'},
  finder:{flex:1,position:'relative',alignItems:'center',justifyContent:'center',paddingBottom:90},scanColumn:{alignItems:'center'},frame:{position:'relative',overflow:'hidden',borderRadius:20},corner:{position:'absolute',width:42,height:42,borderColor:'#FFFFFF',borderWidth:0},cornerTL:{top:0,left:0,borderTopWidth:4,borderLeftWidth:4,borderTopLeftRadius:20},cornerTR:{top:0,right:0,borderTopWidth:4,borderRightWidth:4,borderTopRightRadius:20},cornerBL:{bottom:0,left:0,borderBottomWidth:4,borderLeftWidth:4,borderBottomLeftRadius:20},cornerBR:{bottom:0,right:0,borderBottomWidth:4,borderRightWidth:4,borderBottomRightRadius:20},
  scanCaption:{gap:12,alignItems:'center'},caption:{color:'#FFFFFF',fontSize:16,fontWeight:'800'},bottom:{position:'absolute',left:24,right:24,height:84,alignItems:'center',justifyContent:'center'},shutterOuter:{width:84,height:84,borderRadius:42,borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},shutter:{width:72,height:72,borderRadius:36,backgroundColor:'#FFFFFF'},album:{position:'absolute',right:0,width:48,height:48,borderRadius:14,overflow:'hidden',backgroundColor:'#26303D',alignItems:'center',justifyContent:'center'},
  permission:{flex:1,alignItems:'center',justifyContent:'center',padding:28},permissionIcon:{width:88,height:88,borderRadius:28,backgroundColor:'#EAF2FF',alignItems:'center',justifyContent:'center',marginBottom:26},permissionTitle:{color:'#FFFFFF',fontSize:23,fontWeight:'700',textAlign:'center'},permissionCopy:{color:'#BDC7D6',fontSize:15,lineHeight:25,textAlign:'center',marginTop:14},permissionActions:{alignSelf:'stretch',gap:12,marginTop:32},note:{color:colors.muted,fontSize:14,lineHeight:23},error:{position:'absolute',bottom:150,left:24,right:24,color:'#FFFFFF',fontSize:14,textAlign:'center'},
});
