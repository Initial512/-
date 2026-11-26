import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'flash' | 'camera' | 'overview' | 'records' | 'person' | 'back' | 'more' | 'details' | 'check' | 'retry' | 'close' | 'chevron' | 'chevronBack' | 'library' | 'settings' | 'sliders' | 'trash' | 'storage' | 'home'
  | 'plus' | 'meal' | 'recipe' | 'flame' | 'carbs' | 'fat' | 'protein' | 'sparkles' | 'calendar' | 'key' | 'lock' | 'warning' | 'document' | 'shield' | 'trends' | 'photo' | 'pencil' | 'search' | 'arrowUp' | 'clock' | 'mail' | 'logout' | 'eye' | 'eyeOff';
const paths: Partial<Record<IconName, string>> = {
  flash: 'm13 2-8 12h6l-1 8 9-13h-7l1-7Z',
  clock: 'M12 7v5l3 2',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  lock: 'M8 10V7a4 4 0 0 1 8 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2ZM12 14v3',
  logout: 'M11 4H4v16h7M9 12h12m-4-4 4 4-4 4',
  eye: 'M2 12c2.6-4 6-6 10-6s7.4 2 10 6c-2.6 4-6 6-10 6s-7.4-2-10-6Z',
  eyeOff: 'M3 3l18 18M6 8C4.5 9 3.2 10.3 2 12c2.6 4 6 6 10 6 1.5 0 2.9-.3 4.2-.9M10 6.2c.7-.1 1.3-.2 2-.2 4 0 7.4 2 10 6-.8 1.2-1.7 2.2-2.6 3.1',
  search: 'M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15ZM16 16l4.5 4.5', arrowUp: 'M12 19V5M6 11l6-6 6 6',
  plus: 'M12 5v14M5 12h14', meal: 'M5 3v7M8 3v7M2 3v7h6M5 10v11M18 3c-4 4-4 9 0 9V3v18',
  pencil: 'm16 4 4 4M4 20l4.5-1L20 7.5 16.5 4 5 15.5Z',
  recipe: 'M7 13.5a4.5 4.5 0 1 1 1.6-8.7 4.5 4.5 0 0 1 6.8 0A4.5 4.5 0 1 1 17 13.5V21H7v-7.5ZM7 17h10',
  flame: 'M13 2c1 6 7 7 7 13a8 8 0 0 1-16 0c0-5 4-9 6-11 0 4 1 5 2 6l1-8ZM12 14c-4 4-2 7 0 7s4-3 0-7Z',
  carbs: 'M12 22V3M12 8C5 8 4 4 5 2c4 0 7 3 7 6ZM12 14c7 0 8-4 7-6-4 0-7 3-7 6ZM12 19c-7 0-8-4-7-6 4 0 7 3 7 6Z',
  fat: 'M12 2C9 7 5 10 5 15a7 7 0 0 0 14 0c0-5-4-8-7-13Z',
  protein: 'M9 3c4-2 10 2 11 7s-3 11-8 11S3 18 3 13s3-4 6-10ZM10 8l5 2-1 6-5-1Z',
  sparkles: 'm10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM20 2v6M17 5h6',
  overview: 'M4 20V12M10 20V5M16 20V9M22 20H2',
  person: 'M4 22v-2a8 8 0 0 1 16 0v2Z',
  back: 'M14 4 6 12l8 8M6 12h14', more: '', details: 'M10 5H5v14h5M10 8h10M10 12h7M10 16h10',
  check: 'm4 12 5 5L21 5', retry: 'M20 8A8 8 0 1 0 20 16M20 3v5h-5',
  close: 'm6 6 12 12M18 6 6 18', chevron: 'm9 5 7 7-7 7', chevronBack: 'm15 5-7 7 7 7',
  records: 'M7 3H4v18h16V3h-3M8 9h8M8 13h8M8 17h5',
  library: 'm3 17 6-6 4 4 3-3 5 5',
  settings: 'M10 1h4l.6 2.6 1.4.6 2.3-1.4 2.9 2.9-1.4 2.3.6 1.4L23 10v4l-2.6.6-.6 1.4 1.4 2.3-2.9 2.9-2.3-1.4-1.4.6L14 23h-4l-.6-2.6-1.4-.6-2.3 1.4-2.9-2.9L4.2 16l-.6-1.4L1 14v-4l2.6-.6.6-1.4-1.4-2.3 2.9-2.9L8 4.2l1.4-.6Z',
  sliders: 'M3 6h18M3 12h18M3 18h18M8 4v4m8 2v4m-6 2v4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  storage: 'M3 12l3-7h12l3 7v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 12h18M7 15.5h.01M11 15.5h.01',
  home: 'm3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
  // W1：VISUAL_SPEC §5 新增图标；线宽由 Icon 按尺寸统一换算
  calendar: 'M3 5h18v16H3ZM3 10h18M8 3v4M16 3v4', key: 'M10.5 13.5 20 4M16 8l3 3M14 10l2 2',
  warning: 'M12 3 2 21h20ZM12 10v5M12 18h.01', shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z',
  document: 'M5 3h9l5 5v13H5ZM14 3v6h5M8 13h8M8 17h6',
  trends: 'M3 17l6-6 4 4 8-8M15 7h6v6', photo: 'M4 5h16v14H4ZM8 13l2.5 2.5L16 10',
};
// Filled silhouettes share the original 24 dp grid. Cutouts use even-odd fill.
const filled: Partial<Record<IconName, string>> = {
  flame: 'M13 1c1 6 8 8 8 14a9 9 0 0 1-18 0c0-5 4-9 7-12 0 4 1 5 2 6l1-8ZM12 13c-4 5-3 8 0 8s4-3 0-8Z',
  meal: 'M2 2h2v6h1V2h2v6h1V2h2v7a4 4 0 0 1-3 4v9H5v-9a4 4 0 0 1-3-4V2Zm17 0h2v20h-3v-9h-3V9c0-4 2-7 4-7Z',
  recipe: 'M7.2 4.2a5 5 0 0 1 9.6 0A5 5 0 0 1 18 13.8V16H6v-2.2A5 5 0 0 1 7.2 4.2ZM6 18h12v4H6v-4Z',
  carbs: 'M11 22V7C6 8 3 6 3 2c5-1 8 1 9 4 1-3 4-4 8-4 1 4-2 6-7 7v4c2-4 5-5 8-4 0 4-3 7-8 7v6h-2ZM3 11c5-1 8 2 8 7-5 0-8-2-8-7Z',
  fat: 'M12 1C9 6 4 11 4 16a8 8 0 0 0 16 0c0-5-5-10-8-15ZM8 14c-1 3 0 5 3 6v-2c-2-1-2-2-1-4Z',
  protein: 'M10 2c5-2 11 3 12 8s-4 12-10 12S1 18 2 12s5-5 8-10Zm2 5c-2 0-2 3-4 5-2 3 0 6 3 6 4 0 7-4 6-7-1-2-3-4-5-4Z',
  home: 'M2 10 12 1l10 9-2 2-1-1v11h-5v-7h-4v7H5V11l-1 1-2-2Z',
  person: 'M12 1a5 5 0 1 1 0 10 5 5 0 0 1 0-10ZM2 22v-2a10 8 0 0 1 20 0v2H2Z',
};
/**
 * 描边图标在屏幕上的目标线宽（dp）。按尺寸换算回 24 网格，18–30 号图标渲染出来都是 1.75dp；
 * 网格线宽夹在 1.4–2.6 之间，所以更小的图标略细（14 号约 1.5dp）、更大的略粗，避免糊成一团或细成发丝。
 */
const ICON_STROKE = 1.75;
export function Icon({ name, color, size = 24, weight, strokeWidth = ICON_STROKE }: { name: IconName; color: string; size?: number; weight?: 'fill' | 'regular'; strokeWidth?: number }) {
  const solid = weight !== 'regular' && filled[name];
  if (solid) return <Svg width={size} height={size} viewBox="0 0 24 24" accessible={process.env.EXPO_OS === 'web' ? undefined : false}><Path d={solid} fill={color} fillRule="evenodd" /></Svg>;
  const stroke = Math.min(2.6, Math.max(1.4, (strokeWidth * 24) / size));
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" accessible={process.env.EXPO_OS === 'web' ? undefined : false}>
    {name === 'camera' ? <><Path d="M8 5 10 2h4l2 3h5v16H3V5Z" /><Circle cx={12} cy={13} r={4} /></> : null}
    {name === 'person' ? <Circle cx={12} cy={6} r={4} /> : null}
    {name === 'more' ? <><Circle cx={5} cy={12} r={1.3} fill={color} /><Circle cx={12} cy={12} r={1.3} fill={color} /><Circle cx={19} cy={12} r={1.3} fill={color} /></> : null}
    {name === 'records' ? <Rect x={8} y={2} width={8} height={3} rx={1} /> : null}
    {name === 'library' ? <><Rect x={2} y={3} width={20} height={18} rx={2} /><Circle cx={16} cy={8} r={2} /></> : null}
    {name === 'key' ? <Circle cx={7.5} cy={16.5} r={4} /> : null}
    {name === 'settings' ? <Circle cx={12} cy={12} r={3} /> : null}
    {name === 'clock' ? <Circle cx={12} cy={12} r={9} /> : null}
    {name === 'eye' ? <Circle cx={12} cy={12} r={2.5} /> : null}
    {paths[name] ? <Path d={paths[name]} /> : null}
  </Svg>;
}
