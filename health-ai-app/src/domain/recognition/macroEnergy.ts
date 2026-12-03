/** Apply the same energy tolerance to detailed and central meal estimates. */
export function assessMacroEnergy(nutrients: { kcal: number; protein_g: number; fat_g: number; carbs_g: number }) {
  const { kcal, protein_g, fat_g, carbs_g } = nutrients;
  const macroEnergy = 4 * (protein_g + carbs_g) + 9 * fat_g;
  const tolerance = Math.max(15, Math.max(kcal, macroEnergy) * 0.25);
  return { macroEnergy, tolerance, inconsistent: Math.abs(kcal - macroEnergy) > tolerance };
}
