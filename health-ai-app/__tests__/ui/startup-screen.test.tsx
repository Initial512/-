import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { StartupFallback } from '../../src/app/StartupFallback.tsx';
import startup from '../../assets/brand/startup.json';

jest.mock('expo-status-bar', () => ({ StatusBar: jest.fn(() => null) }));

test.each(['android', 'ios', 'web'] as const)('%s loading view centers the static splash artwork', async (platform) => {
  const os = jest.replaceProperty(Platform, 'OS', platform);
  const statusBar = jest.mocked(StatusBar);
  statusBar.mockClear();
  try {
    await render(<StartupFallback initError={null} onRetry={jest.fn()} />);
    const root = screen.getByLabelText('正在打开本地数据库');
    expect(StyleSheet.flatten(root.props.style)).toMatchObject({
      backgroundColor: startup.backgroundColor, alignItems: 'center', justifyContent: 'center',
    });
    const art = screen.getByTestId('startup-art');
    expect(art.props.source).toBe(require('../../assets/brand/splash-icon.png'));
    expect(StyleSheet.flatten(art.props.style)).toMatchObject({ width: startup.imageWidth, height: startup.imageWidth });
    expect(screen.queryByRole('progressbar')).toBeNull();
    if (platform === 'android') expect(statusBar.mock.calls[0]?.[0]).toMatchObject({ style: 'dark' });
  } finally {
    os.restore();
  }
});
