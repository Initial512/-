import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'camera' | 'overview' | 'records' | 'person' | 'back' | 'more' | 'details' | 'check' | 'retry' | 'close' | 'chevron' | 'library' | 'settings' | 'trash' | 'home';
const paths: Partial<Record<IconName, string>> = {
  overview: 'M4 20V12M10 20V5M16 20V9M22 20H2',
  person: 'M4 22v-2a8 8 0 0 1 16 0v2Z',
  back: 'M14 4 6 12l8 8M6 12h14', more: '', details: 'M10 5H5v14h5M10 8h10M10 12h7M10 16h10',
  check: 'm4 12 5 5L21 5', retry: 'M20 8A8 8 0 1 0 20 16M20 3v5h-5',
  close: 'm6 6 12 12M18 6 6 18', chevron: 'm9 5 7 7-7 7',
  records: 'M7 3H4v18h16V3h-3M8 9h8M8 13h8M8 17h5',
  library: 'm3 17 6-6 4 4 3-3 5 5', settings: 'M12 8v8M8 12h8',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  home: 'm3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7',
};
export function Icon({ name, color, size = 24 }: { name: IconName; color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
    {name === 'camera' ? <><Path d="M8 5 10 2h4l2 3h5v16H3V5Z" /><Circle cx={12} cy={13} r={4} /></> : null}
    {name === 'person' ? <Circle cx={12} cy={6} r={4} /> : null}
    {name === 'more' ? <><Circle cx={5} cy={12} r={1} fill={color} /><Circle cx={12} cy={12} r={1} fill={color} /><Circle cx={19} cy={12} r={1} fill={color} /></> : null}
    {name === 'records' ? <Rect x={8} y={2} width={8} height={3} rx={1} /> : null}
    {name === 'library' ? <><Rect x={2} y={3} width={20} height={18} rx={2} /><Circle cx={16} cy={8} r={2} /></> : null}
    {paths[name] ? <Path d={paths[name]} /> : null}
  </Svg>;
}
