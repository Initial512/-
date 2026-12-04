import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import type { ComponentProps, PropsWithChildren } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { recognitionFromRow } from '../../src/application/recognitionResult.ts';
import type { DashboardMeal } from '../../src/domain/dashboard/dashboard.ts';
import type { IntakePortion } from '../../src/domain/meals/intakePortion.ts';
import { parseProviderFoodRecognition } from '../../src/infrastructure/deepseek/foodRecognition.ts';
import type { MealListRow } from '../../src/infrastructure/persistence/mealRepository.ts';
import { MealResultScreen } from '../../src/features/meals/MealResultScreen.tsx';
import { MoonlightProvider } from '../../src/ui/moonlight/theme.tsx';

jest.mock('expo-font', () => ({ useFonts: () => [true] }));
jest.mock('../../src/ui/qingshi/Texture.tsx', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Text } = jest.requireActual('react-native') as typeof import('react-native');
  const actual = jest.requireActual('../../src/ui/qingshi/Texture.tsx') as typeof import('../../src/ui/qingshi/Texture.tsx');
  return {
    ...actual,
    NumberText: ({ value, decimals = 0, children, ...rest }: { value: number; decimals?: number; children?: React.ReactNode }) =>
      React.createElement(Text, rest, value.toFixed(decimals), children),
  };
});

const BREAKFAST_PLATTER = {
  format: 'central-meal-v2',
  meal_name: '英式早餐拼盘',
  dishes: ['茄汁豆', '薯条', '香肠'],
  grams: 400,
  kcal: 700,
  carbs_g: 65,
  fat_g: 38,
  protein_g: 22,
};

const BEEF_NOODLES = {
  format: 'central-meal-v2',
  meal_name: '牛肉面',
  dishes: [] as string[],
  grams: 520,
  kcal: 560,
  carbs_g: 74,
  fat_g: 14,
  protein_g: 30,
};

const LEGACY_V2_PLATTER_WITH_ANALYSIS = {
  ...BREAKFAST_PLATTER,
  analysis: '茄汁豆、薯条和一根香肠分区摆放在白色餐盘上。',
};

const V1_BENTO = {
  format: 'central-meal-v1',
  meal_name: '鸡肉便当',
  dishes: ['米饭', '鸡肉', '西兰花'],
  ingredients: ['鸡胸肉', '生菜叶'],
  grams: 440,
  kcal: 560,
  carbs_g: 72,
  fat_g: 16,
  protein_g: 32,
};

function Providers({ children }: PropsWithChildren) {
  return <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 44, left: 0, right: 0, bottom: 34 } }}>
    <MoonlightProvider>{children}</MoonlightProvider>
  </SafeAreaProvider>;
}

function buildCentralProps(
  payload: typeof BREAKFAST_PLATTER | typeof BEEF_NOODLES | typeof LEGACY_V2_PLATTER_WITH_ANALYSIS | typeof V1_BENTO,
  overrides: {
    presentation?: 'result' | 'detail';
    ratio?: IntakePortion;
    mealType?: '早餐' | '午餐' | '晚餐' | '加餐' | null;
    onChangePhotoIntake?: ComponentProps<typeof MealResultScreen>['onChangePhotoIntake'];
    onComplete?: ComponentProps<typeof MealResultScreen>['onComplete'];
  } = {},
): ComponentProps<typeof MealResultScreen> {
  const ratio = overrides.ratio ?? 1;
  const rawJson = JSON.stringify(payload);
  const parsed = parseProviderFoodRecognition(rawJson);
  if (!parsed.ok) throw new Error(parsed.reason);
  const capturedAt = Date.UTC(2026, 11, 3, 1, 15); // 09:15 +08:00 -> 早餐
  const kcal = payload.kcal * ratio;
  const meal: DashboardMeal = {
    id: 'meal-v2',
    capturedAt,
    tzOffset: 480,
    mealType: overrides.mealType ?? null,
    status: 'completed',
    names: [payload.meal_name],
    photoPath: 'photos/v2.jpg',
    photoAvailable: true,
    captureSource: 'camera',
    jobState: 'completed',
    incomplete: false,
    nutrition: {
      kcal,
      low: kcal,
      high: kcal,
      protein: payload.protein_g * ratio,
      fat: payload.fat_g * ratio,
      carbs: payload.carbs_g * ratio,
    },
    recognition: { quality: 'reliable', candidateCount: 1 },
  };
  const record: MealListRow = {
    meal_id: meal.id,
    captured_at_utc: capturedAt,
    local_tz_offset_min: 480,
    meal_type: overrides.mealType ?? null,
    statistics_date: '2026-12-03',
    meal_status: 'completed',
    revision: 1,
    photo_id: 'photo-1',
    relative_path: 'photos/v2.jpg',
    photo_status: 'local_saved',
    byte_size: 1024,
    job_id: 'job-1',
    job_photo_id: 'photo-1',
    job_state: 'completed',
    attempts: 1,
    next_attempt_at: null,
    last_error_class: null,
    last_error_message: null,
    last_http_status: 200,
    model: 'deepseek',
    finish_reason: 'stop',
    prompt_tokens: null,
    completion_tokens: null,
    total_tokens: null,
    latency_ms: null,
    raw_content_excerpt: null,
    result_json: JSON.stringify(parsed.value),
    snapshot_foods_json: JSON.stringify([{
      id: 'food-0',
      intake_ratio: ratio,
      display_name: payload.meal_name,
      kcal,
      whole_dish: 0,
      visible_count: null,
      estimated_portion_g: payload.grams * ratio,
    }]),
    food_corrections_json: '[]',
    food_source_photos_json: JSON.stringify({ foods: { 'food-0': 'photo-1' }, corrections: {} }),
  };
  return {
    presentation: overrides.presentation ?? 'result',
    meal,
    record,
    photos: [{ id: 'photo-1', uri: 'file:///v2.jpg', available: true }],
    photoUri: 'file:///v2.jpg',
    photoCount: 1,
    consentMatches: true,
    hasKey: true,
    pauseReason: null,
    running: false,
    refreshingError: false,
    managed: true,
    onBack: jest.fn(),
    onComplete: overrides.onComplete ?? jest.fn(async () => {}),
    onRetry: jest.fn(async () => {}),
    onRetake: jest.fn(),
    onAiKey: jest.fn(),
    onConfirmDelete: jest.fn(async () => true),
    onCorrect: jest.fn(async () => {}),
    onAppend: jest.fn(),
    onChangePhotoIntake: overrides.onChangePhotoIntake ?? jest.fn(async () => {}),
  };
}

test('英式早餐拼盘（不含 analysis 的 v2 原始 JSON）：新版解析器输出 dishes，菜品卡只显示三个标签，份量依次显示 700/350/175 kcal，餐次可保存和恢复', async () => {
  expect('analysis' in BREAKFAST_PLATTER).toBe(false);
  const onChangePhotoIntake = jest.fn<NonNullable<ComponentProps<typeof MealResultScreen>['onChangePhotoIntake']>>(async () => {});
  const onComplete = jest.fn<ComponentProps<typeof MealResultScreen>['onComplete']>(async () => {});
  const initialProps = buildCentralProps(BREAKFAST_PLATTER, { onChangePhotoIntake, onComplete });
  expect(recognitionFromRow(initialProps.record)?.central_meal).toEqual({ dishes: ['茄汁豆', '薯条', '香肠'] });

  const view = await render(<Providers><MealResultScreen {...initialProps} /></Providers>);

  // 1. 顶部照片、识别状态、热量、主餐标题和三项营养保持现状
  expect(screen.getByLabelText('本机餐食照片')).toBeTruthy();
  expect(screen.getByText('AI 已识别')).toBeTruthy();
  expect(screen.getByLabelText('照片已保存，AI 已识别')).toBeTruthy();
  expect(screen.getByText('照片已保存')).toBeTruthy();
  expect(screen.getByRole('header', { name: '约 700' })).toBeTruthy();
  expect(screen.getByTestId('meal-main-title')).toHaveTextContent('英式早餐拼盘');
  expect(screen.getByText('22.0 g')).toBeTruthy();
  expect(screen.getByText('38.0 g')).toBeTruthy();
  expect(screen.getByText('65.0 g')).toBeTruthy();

  // 2. 「菜品」卡直接展示 central_meal.dishes 的三个标签，不展示旧「食物列表」或「AI 分析」
  expect(screen.queryByRole('header', { name: '食物列表' })).toBeNull();
  expect(screen.queryByRole('header', { name: 'AI 分析' })).toBeNull();
  const dishesCard = screen.getByTestId('meal-dishes-card');
  expect(within(dishesCard).getByRole('header', { name: '菜品' })).toBeTruthy();
  expect(within(dishesCard).queryByText('3 项')).toBeNull();
  const dishesList = within(dishesCard).getByTestId('meal-dishes-list');
  expect(dishesList.children).toHaveLength(3);
  for (const dish of BREAKFAST_PLATTER.dishes) expect(within(dishesList).getByText(dish)).toBeTruthy();
  expect(within(dishesCard).queryByText(/400|kcal|食材|包含菜品/)).toBeNull();
  expect(screen.queryByText(/400\s*g/)).toBeNull();

  // 3. 默认整份，切换到 ½ 份和 ¼ 份时直接展示 meal.nutrition（700 -> 350 -> 175），不重复乘比例
  expect(screen.getByRole('radio', { name: '照片 1 整份', checked: true })).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ½ 份' }));
  expect(onChangePhotoIntake).toHaveBeenLastCalledWith('photo-1', 0.5);
  await view.rerender(<Providers><MealResultScreen {...buildCentralProps(BREAKFAST_PLATTER, { ratio: 0.5, onChangePhotoIntake, onComplete })} /></Providers>);
  expect(screen.getByRole('header', { name: '约 350' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: '照片 1 ½ 份', checked: true })).toBeTruthy();
  expect(screen.getByText('11.0 g')).toBeTruthy();
  expect(screen.getByText('19.0 g')).toBeTruthy();
  expect(screen.getByText('32.5 g')).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: '照片 1 ¼ 份' }));
  expect(onChangePhotoIntake).toHaveBeenLastCalledWith('photo-1', 0.25);
  await view.rerender(<Providers><MealResultScreen {...buildCentralProps(BREAKFAST_PLATTER, { ratio: 0.25, onChangePhotoIntake, onComplete })} /></Providers>);
  expect(screen.getByRole('header', { name: '约 175' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: '照片 1 ¼ 份', checked: true })).toBeTruthy();

  // 4. 餐次切换、保存与恢复
  expect(screen.getByRole('button', { name: '早餐' }).props.accessibilityState.selected).toBe(true);
  await fireEvent.press(screen.getByRole('button', { name: '午餐' }));
  await fireEvent.press(screen.getByRole('button', { name: '完成记录' }));
  expect(onComplete).toHaveBeenCalledWith('午餐');

  await view.rerender(<Providers><MealResultScreen {...buildCentralProps(BREAKFAST_PLATTER, { ratio: 0.25, mealType: '午餐', onChangePhotoIntake, onComplete })} /></Providers>);
  expect(screen.getByRole('button', { name: '午餐' }).props.accessibilityState.selected).toBe(true);
  expect(screen.getByRole('button', { name: '早餐' }).props.accessibilityState.selected).toBe(false);
});

test.each([
  { presentation: 'result', pageTitle: '识别结果', energyLabel: '估算热量' },
  { presentation: 'detail', pageTitle: '餐食详情', energyLabel: '本餐热量' },
] as const)('$pageTitle：单菜菜名先于热量，保留份量控件并隐藏空菜品卡', async ({ presentation, pageTitle, energyLabel }) => {
  expect('analysis' in BEEF_NOODLES).toBe(false);
  const props = buildCentralProps(BEEF_NOODLES, { presentation });
  expect(recognitionFromRow(props.record)?.central_meal).toEqual({ dishes: [] });

  await render(<Providers><MealResultScreen {...props} /></Providers>);
  const page = screen.getByRole('header', { name: pageTitle });
  const title = screen.getByRole('header', { name: '牛肉面' });
  const calories = screen.getByRole('header', { name: '约 560' });
  const headers = screen.getAllByRole('header');
  expect(headers.slice(0, 3)).toEqual([page, title, calories]);
  expect(screen.getByTestId('meal-main-title')).toBe(title);
  expect(screen.getByText(energyLabel)).toBeTruthy();
  expect(screen.getByText('份量')).toBeTruthy();
  expect(screen.getByRole('radio', { name: '照片 1 整份', checked: true })).toBeTruthy();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
  expect(screen.queryByRole('header', { name: '菜品' })).toBeNull();
  expect(screen.queryByRole('header', { name: '食物列表' })).toBeNull();
});

test.each(['processing', 'failed_final'] as const)('餐食详情在重新识别任务为 %s 时保留日期与原估算', async jobState => {
  const props = buildCentralProps(BEEF_NOODLES, { presentation: 'detail' });
  await render(<Providers><MealResultScreen {...props}
    meal={{ ...props.meal!, jobState }} record={{ ...props.record!, job_state: jobState }} /></Providers>);

  expect(screen.getByText('12月3日 09:15')).toBeTruthy();
  expect(screen.getByRole('header', { name: '约 560' })).toBeTruthy();
  expect(screen.getAllByText('本餐热量')).toHaveLength(1);
});

test('历史带 analysis 的 v2 原始 JSON：新版解析器丢弃 analysis，页面仅展示三个菜品标签', async () => {
  const props = buildCentralProps(LEGACY_V2_PLATTER_WITH_ANALYSIS);
  expect(recognitionFromRow(props.record)?.central_meal).toEqual({ dishes: ['茄汁豆', '薯条', '香肠'] });

  await render(<Providers><MealResultScreen {...props} /></Providers>);
  const dishesCard = screen.getByTestId('meal-dishes-card');
  const dishesList = within(dishesCard).getByTestId('meal-dishes-list');
  expect(dishesList.children).toHaveLength(3);
  for (const dish of LEGACY_V2_PLATTER_WITH_ANALYSIS.dishes) expect(within(dishesList).getByText(dish)).toBeTruthy();
  expect(screen.queryByText(LEGACY_V2_PLATTER_WITH_ANALYSIS.analysis)).toBeNull();
});

test('旧记录（无 central_meal）沿用已保存比例和餐次，且隐藏「菜品」卡', async () => {
  const legacyFoods = [
    { id: 'f-1', intake_ratio: 0.5, display_name: '米饭', kcal: 105 },
    { id: 'f-2', intake_ratio: 0.5, display_name: '番茄炒蛋', kcal: 95 },
  ];
  const base = buildCentralProps(BREAKFAST_PLATTER, { ratio: 0.5, mealType: '晚餐' });
  const legacyProps: ComponentProps<typeof MealResultScreen> = {
    ...base,
    meal: {
      ...base.meal!,
      names: ['米饭', '番茄炒蛋'],
      nutrition: { kcal: 200, low: 200, high: 200, protein: 7, fat: 6.5, carbs: 27 },
    },
    record: {
      ...base.record!,
      result_json: JSON.stringify({
        food_items: [
          { display_name: '米饭', estimated_portion_g: 180, portion_lower_g: 180, portion_upper_g: 180, kcal: 210, protein_g: 4, fat_g: 0.5, carbs_g: 46, visual_evidence: '', preparation: '', possible_hidden_ingredients: [], needs_user_confirmation: false },
          { display_name: '番茄炒蛋', estimated_portion_g: 160, portion_lower_g: 160, portion_upper_g: 160, kcal: 190, protein_g: 10, fat_g: 13, carbs_g: 8, visual_evidence: '', preparation: '', possible_hidden_ingredients: [], needs_user_confirmation: false },
        ],
        shared_plate_or_portion_ambiguous: false,
        unreliable_image: false,
        uncertainty_notes: [],
      }),
      snapshot_foods_json: JSON.stringify(legacyFoods),
      food_source_photos_json: JSON.stringify({ foods: { 'f-1': 'photo-1', 'f-2': 'photo-1' }, corrections: {} }),
    },
  };

  await render(<Providers><MealResultScreen {...legacyProps} /></Providers>);
  expect(screen.getByRole('header', { name: '约 200' })).toBeTruthy();
  expect(screen.getByTestId('meal-main-title')).toHaveTextContent('米饭、番茄炒蛋');
  expect(screen.queryByRole('header', { name: '食物列表' })).toBeNull();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
  expect(screen.getByRole('radio', { name: '照片 1 ½ 份', checked: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: '晚餐' }).props.accessibilityState.selected).toBe(true);
});

test('v1 记录只展示 dishes 菜名标签且不展示 ingredients；空 dishes 时隐藏整卡', async () => {
  const view = await render(<Providers><MealResultScreen {...buildCentralProps(V1_BENTO)} /></Providers>);
  const dishesCard = screen.getByTestId('meal-dishes-card');
  expect(within(dishesCard).getByRole('header', { name: '菜品' })).toBeTruthy();
  for (const dish of V1_BENTO.dishes) expect(within(dishesCard).getByText(dish)).toBeTruthy();
  for (const ingredient of V1_BENTO.ingredients) expect(screen.queryByText(ingredient)).toBeNull();

  await view.rerender(<Providers><MealResultScreen {...buildCentralProps({ ...V1_BENTO, dishes: [] })} /></Providers>);
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
});

test('识别中、失败和无结果继续走原交互，不显示「菜品」卡', async () => {
  const base = buildCentralProps(BREAKFAST_PLATTER);
  const view = await render(<Providers><MealResultScreen {...base}
    meal={{ ...base.meal!, status: 'processing', nutrition: null, jobState: 'processing' }}
    record={{ ...base.record!, meal_status: 'processing', job_state: 'processing', result_json: null, snapshot_foods_json: '[]' }} /></Providers>);
  expect(screen.getByRole('header', { name: '正在识别' })).toBeTruthy();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();

  await view.rerender(<Providers><MealResultScreen {...base}
    meal={{ ...base.meal!, status: 'failed_final', nutrition: null, jobState: 'failed_final' }}
    record={{ ...base.record!, meal_status: 'failed_final', job_state: 'failed_final', last_error_class: 'network', result_json: null, snapshot_foods_json: '[]' }} /></Providers>);
  expect(screen.getByRole('header', { name: '识别未完成' })).toBeTruthy();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();

  await view.rerender(<Providers><MealResultScreen {...base}
    meal={{ ...base.meal!, status: 'completed', nutrition: null, recognition: { quality: 'reliable', candidateCount: 0 } }}
    record={{ ...base.record!, result_json: JSON.stringify({ food_items: [], shared_plate_or_portion_ambiguous: false, unreliable_image: false, uncertainty_notes: [] }), snapshot_foods_json: '[]' }} /></Providers>);
  expect(screen.getByRole('header', { name: '没有识别出食物' })).toBeTruthy();
  expect(screen.queryByTestId('meal-dishes-card')).toBeNull();
  expect(screen.getByRole('button', { name: '重新拍摄' })).toBeTruthy();
});
