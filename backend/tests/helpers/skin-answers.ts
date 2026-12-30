import { EMPTY_ANSWERS } from '@/modules/skin-profile/skin-answers.js';

/** Answer columns of a snapshot from the older profile form: everything it never asked is empty, as the migration leaves it. */
export function unansweredColumns() {
  const { concernIds: _c, beautyGoalIds: _g, allergyIngredientIds: _a, ...columns } = EMPTY_ANSWERS;
  return { ...columns, allergies: [] as Array<{ ingredient: { id: string; nameEn: string; nameAr: string | null; isActive: boolean } }> };
}
