// Metro uses this module for the managed gateway build. The import source
// remains available to the server export and older separately built variants.
import type { Recipe } from '../domain/recipes/catalog.ts';

export const RECIPE_DATA: readonly Recipe[] = [];
export const RECIPE_COVERS: Readonly<Record<string, number>> = {};
