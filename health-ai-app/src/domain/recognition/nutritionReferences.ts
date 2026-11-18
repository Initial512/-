// USDA FoodData Central SR Legacy, per 100 g of edible food.
export const NUTRITION_REFERENCES = {
  plain_rice: { id: 'usda-fdc:169757', kcal: 130, protein_g: 2.69, fat_g: 0.28, carbs_g: 28.17 },
  boiled_egg: { id: 'usda-fdc:173424', kcal: 155, protein_g: 12.58, fat_g: 10.61, carbs_g: 1.12 },
  apple: { id: 'usda-fdc:171688', kcal: 52, protein_g: 0.26, fat_g: 0.17, carbs_g: 13.81 },
};

type ReferenceKey = keyof typeof NUTRITION_REFERENCES;

export function namedNutritionReference(name: string): ReferenceKey | undefined {
  const normalized = name.normalize('NFKC').trim().toLowerCase();
  if (/^(熟?白米[饭飯]|白[饭飯]|米[饭飯]|(?:cooked )?(?:white )?rice)$/.test(normalized)) return 'plain_rice';
  if (/^(水煮[鸡雞]?蛋|白煮蛋|boiled egg)$/.test(normalized)) return 'boiled_egg';
  if (/^(生?[苹蘋]果|raw apple|apple)$/.test(normalized)) return 'apple';
}
