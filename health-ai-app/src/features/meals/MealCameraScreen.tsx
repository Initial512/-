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
import { colors } from '../../ui/qingshi/index.tsx';
import { AnimatedCheck, PulseDot } from '../../ui/qingshi/premium/index.ts';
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
export function MealCameraScreen({ managed = false, appendMode = false, backfilledAt, retakeTo, uri, stage, message, source, cameraPhotos, onCapture, onLibrary, onClose, onReturnHome, onCancelReview, onRecognize, onAiKey }: {
  appendMode?: boolean; backfilledAt?: string; /** 重新拍摄时新记录将沿用的「原日期 原餐次」。 */ retakeTo?: string;
  managed?: boolean; uri: string | null; stage: CameraStage; hasKey: boolean | null; verified: boolean; message: string | null; source: 'camera' | 'library';
  cameraPhotos: CameraPhotoPort;
  onCapture: (asset: CameraAsset) => void; onLibrary: () => void; onClose: () => void; onReturnHome?: () => void; onCancelReview: () => void; onRecognize: () => void;
  /** 保存即识别：照片先落本机；Key 可用时由队列自动发送，否则只保留在本机。 */ onAiKey: () => void;
}) {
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
  const mounted = useRef(true);
  useEffect(() => {mounted.current = true; return () => {mounted.current = false;};}, []);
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
        status="AI 正在识别这张照片" detail="照片已保存，识别结果会更新到这餐。" busy
        returnLabel="返回首页" onReturn={returnHome} />
    </Modal>;
  }
  return <Modal visible animationType="slide" onRequestClose={close} statusBarTranslucent>
    <StatusBar style="light" />
    <CameraPresentation albumUri={albumUri} uri={uri} stage={stage} message={message} unavailable={!uri && unavailable} permissionLoading={state === 'loading' && !cameraError} cameraError={cameraError} onRetry={() => { setCameraReady(false); setCameraError(false); setCameraAttempt(n => n + 1); }}
      interactionBusy={capturing} onClose={close} onLibrary={() => {if (!busy) void openLibrary();}} onTake={() => {void take();}} shutterDisabled={!cameraReady || capturing}
      torch={torch} onTorch={() => setTorch(v => !v)} onSettings={() => { void Linking.openSettings(); }}
      camera={!uri && !unavailable && foreground ? <CameraView key={cameraAttempt} ref={camera} style={StyleSheet.absoluteFill} facing="back" mode="picture" enableTorch={torch} onCameraReady={() => setCameraReady(true)} onMountError={() => setCameraError(true)} /> : null}
    />
    {stage === 'review' ? <Sheet visible title={appendMode ? '保存添加的照片' : '先把照片存下来'} onClose={onCancelReview}>
      {backfilledAt ? <Text style={s.note}>时间已按你选择的 {backfilledAt} 记录。</Text> : retakeTo && source === 'library' ? <Text style={s.note}>将记录到 {retakeTo}。</Text> : source === 'library' && !appendMode ? <Text style={s.note}>按选图时间记录。</Text> : null}
      <Text style={s.note}>{managed ? '照片会先保存到本机，登录后提交到轻食记服务识别；未登录或没有网络时只保存，不会发送。' : '照片会先保存到本机。Key 可用时会自动发送这张照片识别；没有可用 Key 时只保存，不会发送。'}</Text>
      {message ? <Text accessibilityRole="alert" style={s.note}>{message}</Text> : null}
      <PillButton variant="primary" label={appendMode ? '保存照片' : '保存并识别'} onPress={onRecognize} />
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
    // 照片已拍下 / 已选好时扫描线停下：它表示「在取景」，不该扫过已经定格的照片。
    if (reduceMotion || unavailable || uri) return;
    const loop = Animated.loop(Animated.sequence([Animated.timing(scan, {toValue: 1, duration: 1800, useNativeDriver: true}), Animated.timing(scan, {toValue: 0, duration: 1800, useNativeDriver: true})]));
    loop.start(); return () => loop.stop();
  }, [scan, reduceMotion, unavailable, uri]);
  return <View style={s.root}>
    {camera}
    <View style={[s.top, {top: inset.top + 16}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="关闭相机" disabled={busy} onPress={onClose} style={s.round}><Icon name="close" color="#FFFFFF" size={22} /></Pressable>
      {/* 没有取景（无权限 / 已定格照片）时闪光灯没有意义，不显示，只留占位。 */}
      {unavailable || uri ? <View style={s.roundSpacer} /> : <Pressable accessibilityRole="button" accessibilityLabel={torch ? '关闭闪光灯' : '打开闪光灯'} accessibilityState={{selected:torch}} onPress={onTorch} style={[s.round, torch && s.roundOn]}><Icon name="flash" weight={torch ? 'fill' : 'regular'} color={torch ? '#17243B' : '#FFFFFF'} size={22} /></Pressable>}
    </View>
    {unavailable ? <View style={s.permission}>
      <View style={s.permissionIcon}><Icon name="camera" color="#FFFFFF" size={34} /></View>
      <Text accessibilityRole="header" style={s.permissionTitle}>{cameraError ? '相机启动失败' : permissionLoading ? '正在打开相机' : '让这一餐，留在记录里'}</Text>
      <Text style={s.permissionCopy}>{cameraError ? '暂时无法启动相机，请重试，或从相册选择照片。' : permissionLoading ? '正在读取相机权限…' : '需要相机权限来拍下食物。\n也可以直接从相册选择一张照片。'}</Text>
      <View style={s.permissionActions}><DarkButton primary label={cameraError ? "重试相机" : "去开启"} onPress={cameraError ? () => onRetry?.() : onSettings} disabled={permissionLoading} /><DarkButton label="从相册选择" onPress={onLibrary} /></View>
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
          {uri ? null : <Animated.View style={{position:'absolute',left:4,right:4,height:4,transform:[{translateY:scan.interpolate({inputRange:[0,1],outputRange:[20,size-24]})}]}}>
            <Svg width="100%" height={4}><Defs><LinearGradient id="camera-scan" x1="0" x2="1"><Stop offset="0" stopColor={colors.blue} stopOpacity={0}/><Stop offset=".5" stopColor={colors.blue}/><Stop offset="1" stopColor={colors.blue} stopOpacity={0}/></LinearGradient></Defs><Rect width="100%" height={4} fill="url(#camera-scan)" /></Svg>
          </Animated.View>}
        </View>
        <View testID="camera-scan-caption" style={[s.scanCaption,{marginTop:captionGap}]}><View style={s.captionPill}>{busy ? <PulseDot color="#FFFFFF" size={8} /> : null}<Text accessibilityLiveRegion="polite" style={[s.caption,{fontFamily:numberFontLoaded?'Nunito_800ExtraBold':undefined}]}>{stage === 'saving' ? '正在保存照片' : uri ? '照片已就绪' : '把食物放在框内'}</Text></View></View>
      </View>
    </View>}
    {message && stage !== 'review' ? <View style={s.errorWrap} pointerEvents="none"><Text accessibilityRole="alert" style={s.error}>{message}</Text></View> : null}
    {!unavailable ? <View testID="camera-shutter-area" style={[s.bottom,{bottom:inset.bottom+36}]}>
      <Pressable accessibilityRole="button" accessibilityLabel="拍下这一餐" accessibilityState={{disabled:shutterDisabled || !!uri}} disabled={shutterDisabled || !!uri} onPress={onTake} style={[s.shutterOuter, !!uri && {opacity: 0.35}]}>{({pressed}) => <View style={[s.shutter, pressed && {transform: [{scale: 0.92}]}]}/>}</Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="从相册选择" disabled={locked} onPress={onLibrary} style={s.album}><AlbumThumbnail uri={brokenAlbumUri === albumUri ? null : albumUri} onError={() => setBrokenAlbumUri(albumUri ?? null)} /></Pressable>
    </View> : null}
  </View>;
}
/** 相机黑底上的按钮：主按钮白底墨字，次按钮透明底白描边。站内墨色主按钮放在黑底上几乎看不见。 */
function DarkButton({label, onPress, primary = false, disabled = false}: {label: string; onPress: () => void; primary?: boolean; disabled?: boolean}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
    style={({pressed}) => [s.darkButton, primary ? s.darkPrimary : s.darkSecondary, {opacity: disabled ? 0.45 : pressed ? 0.75 : 1}]}>
    <Text style={[s.darkLabel, {color: primary ? '#17243B' : '#FFFFFF'}]}>{label}</Text>
  </Pressable>;
}
function AlbumThumbnail({uri, onError}: {uri?: string | null; onError: () => void}) {
  return uri ? <Image source={{uri}} onError={onError} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="最近一张可访问的照片" /> : <Icon name="library" color="#FFFFFF" size={26}/>;
}
const s=StyleSheet.create({
  root:{flex:1,backgroundColor:'#000000',overflow:'hidden'},top:{position:'absolute',left:20,right:20,flexDirection:'row',justifyContent:'space-between',zIndex:2},round:{width:44,height:44,borderRadius:22,backgroundColor:'rgba(0,0,0,0.45)',alignItems:'center',justifyContent:'center'},roundOn:{backgroundColor:'#FFD66B'},roundSpacer:{width:44,height:44},
  finder:{flex:1,position:'relative',alignItems:'center',justifyContent:'center',paddingBottom:90},scanColumn:{alignItems:'center'},frame:{position:'relative',overflow:'hidden',borderRadius:20},corner:{position:'absolute',width:42,height:42,borderColor:'#FFFFFF',borderWidth:0},cornerTL:{top:0,left:0,borderTopWidth:4,borderLeftWidth:4,borderTopLeftRadius:20},cornerTR:{top:0,right:0,borderTopWidth:4,borderRightWidth:4,borderTopRightRadius:20},cornerBL:{bottom:0,left:0,borderBottomWidth:4,borderLeftWidth:4,borderBottomLeftRadius:20},cornerBR:{bottom:0,right:0,borderBottomWidth:4,borderRightWidth:4,borderBottomRightRadius:20},
  scanCaption:{gap:12,alignItems:'center'},captionPill:{flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:14,paddingVertical:7,borderRadius:999,backgroundColor:'rgba(0,0,0,0.45)'},caption:{color:'#FFFFFF',fontSize:15,lineHeight:20,fontWeight:'700'},bottom:{position:'absolute',left:24,right:24,height:84,alignItems:'center',justifyContent:'center'},shutterOuter:{width:84,height:84,borderRadius:42,borderWidth:2,borderColor:'#FFFFFF',alignItems:'center',justifyContent:'center'},shutter:{width:72,height:72,borderRadius:36,backgroundColor:'#FFFFFF'},album:{position:'absolute',right:0,width:48,height:48,borderRadius:14,overflow:'hidden',backgroundColor:'#26303D',alignItems:'center',justifyContent:'center'},
  permission:{flex:1,alignItems:'center',justifyContent:'center',padding:28},permissionIcon:{width:80,height:80,borderRadius:40,backgroundColor:'rgba(255,255,255,0.12)',borderWidth:1,borderColor:'rgba(255,255,255,0.18)',alignItems:'center',justifyContent:'center',marginBottom:24},permissionTitle:{color:'#FFFFFF',fontSize:22,lineHeight:30,fontWeight:'700',textAlign:'center'},permissionCopy:{color:'#B8C2D1',fontSize:15,lineHeight:24,textAlign:'center',marginTop:10},permissionActions:{alignSelf:'stretch',gap:12,marginTop:32,maxWidth:420,width:'100%'},darkButton:{minHeight:52,borderRadius:26,alignItems:'center',justifyContent:'center',paddingHorizontal:18},darkPrimary:{backgroundColor:'#FFFFFF'},darkSecondary:{borderWidth:1,borderColor:'rgba(255,255,255,0.4)'},darkLabel:{fontSize:16,lineHeight:22,fontWeight:'600'},note:{color:colors.muted,fontSize:14,lineHeight:23},errorWrap:{position:'absolute',bottom:150,left:24,right:24,alignItems:'center'},error:{color:'#FFFFFF',fontSize:14,lineHeight:20,textAlign:'center',paddingHorizontal:14,paddingVertical:8,borderRadius:14,backgroundColor:'rgba(0,0,0,0.55)',overflow:'hidden'},
});
