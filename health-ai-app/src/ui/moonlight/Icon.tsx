import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'camera' | 'overview' | 'records' | 'person' | 'back' | 'more' | 'details' | 'check' | 'retry' | 'close' | 'chevron' | 'library' | 'settings' | 'trash' | 'home'
  | 'plus' | 'meal' | 'exercise' | 'flame' | 'carbs' | 'fat' | 'protein' | 'sparkles' | 'calendar' | 'key' | 'warning' | 'document' | 'shield' | 'trends' | 'photo';
const paths: Partial<Record<IconName, string>> = {
  plus: 'M12 5v14M5 12h14', meal: 'M5 3v7M8 3v7M2 3v7h6M5 10v11M18 3c-4 4-4 9 0 9V3v18',
  exercise: 'm13 7-4 5 4 3-3 6M13 7l4 5h4M9 12H4M13 15l5 5M15 3h.01',
  flame: 'M13 2c1 6 7 7 7 13a8 8 0 0 1-16 0c0-5 4-9 6-11 0 4 1 5 2 6l1-8ZM12 14c-4 4-2 7 0 7s4-3 0-7Z',
  carbs: 'M12 22V3M12 8C5 8 4 4 5 2c4 0 7 3 7 6ZM12 14c7 0 8-4 7-6-4 0-7 3-7 6ZM12 19c-7 0-8-4-7-6 4 0 7 3 7 6Z',
  fat: 'M12 2C9 7 5 10 5 15a7 7 0 0 0 14 0c0-5-4-8-7-13Z',
  protein: 'M9 3c4-2 10 2 11 7s-3 11-8 11S3 18 3 13s3-4 6-10ZM10 8l5 2-1 6-5-1Z',
  sparkles: 'm10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2ZM20 2v6M17 5h6',
  overview: 'M4 20V12M10 20V5M16 20V9M22 20H2',
  person: 'M4 22v-2a8 8 0 0 1 16 0v2Z',
  back: 'M14 4 6 12l8 8M6 12h14', more: '', details: 'M10 5H5v14h5M10 8h10M10 12h7M10 16h10',
  check: 'm4 12 5 5L21 5', retry: 'M20 8A8 8 0 1 0 20 16M20 3v5h-5',
  close: 'm6 6 12 12M18 6 6 18', chevron: 'm9 5 7 7-7 7',
  records: 'M7 3H4v18h16V3h-3M8 9h8M8 13h8M8 17h5',
  library: 'm3 17 6-6 4 4 3-3 5 5', settings: 'M12 8v8M8 12h8',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  home: 'm3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
  // W1：VISUAL_SPEC §5 新增图标，沿用 1.8 线宽
  calendar: 'M3 5h18v16H3ZM3 10h18M8 3v4M16 3v4', key: 'M10.5 13.5 20 4M16 8l3 3M14 10l2 2',
  warning: 'M12 3 2 21h20ZM12 10v5M12 18h.01', shield: 'M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z',
  document: 'M5 3h9l5 5v13H5ZM14 3v6h5M8 13h8M8 17h6',
  trends: 'M3 17l6-6 4 4 8-8M15 7h6v6', photo: 'M4 5h16v14H4ZM8 13l2.5 2.5L16 10',
};
export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
    {name === 'camera' ? <><Path d="M8 5 10 2h4l2 3h5v16H3V5Z" /><Circle cx={12} cy={13} r={4} /></> : null}
    {name === 'person' ? <Circle cx={12} cy={6} r={4} /> : null}
    {name === 'more' ? <><Circle cx={5} cy={12} r={1} fill={color} /><Circle cx={12} cy={12} r={1} fill={color} /><Circle cx={19} cy={12} r={1} fill={color} /></> : null}
    {name === 'records' ? <Rect x={8} y={2} width={8} height={3} rx={1} /> : null}
    {name === 'library' ? <><Rect x={2} y={3} width={20} height={18} rx={2} /><Circle cx={16} cy={8} r={2} /></> : null}
    {name === 'key' ? <Circle cx={7.5} cy={16.5} r={4} /> : null}
    {paths[name] ? <Path d={paths[name]} /> : null}
  </Svg>;
}
