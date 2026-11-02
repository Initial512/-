import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getCameraFrameLayout } from '../src/features/meals/cameraLayout.ts';

const source = readFileSync(new URL('../src/features/meals/MealCameraScreen.tsx', import.meta.url), 'utf8');

test('相机遮罩使用 20dp 圆角镂空，扫描框将扫描线裁切在同半径内', () => {
  assert.match(source, /fillRule="evenodd"/);
  assert.match(source, /const radius = Math\.min\(20, size \/ 2\)/);
  assert.match(source, /overflow:'hidden',borderRadius:20/);
  assert.doesNotMatch(source, /maskTop|maskBottom|maskLeft|maskRight/);
});

test('相机提示跟随扫描框列并至少留出 24dp，框尺寸适配常见屏幕高度', () => {
  assert.match(source, /scanColumn:\{alignItems:'center'\}/);
  assert.match(source, /style=\{\[s\.scanCaption,\{marginTop:captionGap\}\]\}/);
  assert.match(source, /onLayout=\{event =>/);
  assert.match(source, /finder:\{[^}]*justifyContent:'center',paddingBottom:90\}/);
  assert.match(source, /bottom:\{position:'absolute'[^}]*height:84/);
  assert.doesNotMatch(source, /top:'67%'/);

  for (const height of [640, 740, 844, 915]) {
    const {size, captionGap} = getCameraFrameLayout(390, height);
    assert.ok(size > 0 && size <= height * 0.38, `${height}dp frame fits available height`);
    assert.ok(captionGap >= 24, `${height}dp caption clears the frame and corner outer edge`);
    const captionHeight = 24;
    const scanColumnHeight = size + captionGap + captionHeight;
    const scanColumnTop = (height - 90 - scanColumnHeight) / 2;
    const captionBottom = scanColumnTop + scanColumnHeight;
    for (const bottomInset of [0, 24]) {
      const shutterTop = height - bottomInset - 36 - 84;
      assert.ok(captionBottom <= shutterTop, `${height}dp caption stays above the shutter with ${bottomInset}dp bottom inset`);
    }
  }
  assert.ok(getCameraFrameLayout(360, 640).size <= 296, 'narrow 360dp screen keeps frame inside horizontal margins');
});
