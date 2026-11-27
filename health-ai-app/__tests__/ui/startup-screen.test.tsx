import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { StartupFallback } from '../../src/app/StartupFallback.tsx';
import startup from '../../assets/brand/startup.json';

jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));

test('Android initial loading view matches the native splash without a spinner or progress UI', async () => {
  const platform = jest.replaceProperty(Platform, 'OS', 'android');
  try {
    await render(<StartupFallback initError={null} onRetry={jest.fn()} />);
    const root = screen.getByLabelText('正在打开本地数据库');
    expect(StyleSheet.flatten(root.props.style).backgroundColor).toBe(startup.backgroundColor);
    const art = screen.getByTestId('android-startup-art');
    expect(art.props.source).toBe(require('../../assets/brand/foreground.png'));
    expect(StyleSheet.flatten(art.props.style)).toMatchObject({ width: 240, height: 240 });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(jest.mocked(StatusBar).mock.calls[0]?.[0]).toMatchObject({ style: 'dark' });
  } finally {
    platform.restore();
  }
});
