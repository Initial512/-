/** The record was deleted before the edit could be saved. */
export class MealEditDeletedError extends Error {
  readonly code = 'meal_deleted';
  constructor() { super('记录不可用，无法保存'); this.name = 'MealEditDeletedError'; }
}
