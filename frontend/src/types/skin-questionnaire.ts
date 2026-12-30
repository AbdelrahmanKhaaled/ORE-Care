/** Admin side of the skin questionnaire: `docs/api/skin-profile.md`. */

export interface QuestionnaireTexts {
  titleEn: string;
  titleAr: string;
  descriptionEn: string | null;
  descriptionAr: string | null;
}
export interface QuestionnaireOption {
  code: string;
  isActive: boolean;
  labelEn: string;
  labelAr: string;
}
export interface QuestionnaireQuestion extends QuestionnaireTexts {
  key: string;
  isActive: boolean;
  visibleWhen: { question: string; in: string[] } | null;
  options: QuestionnaireOption[];
}
export interface QuestionnaireScreen extends QuestionnaireTexts {
  key: string;
  questions: QuestionnaireQuestion[];
}
/** Array order is display order. */
export interface QuestionnaireConfig {
  screens: QuestionnaireScreen[];
}

/** What may be changed about a question; fixed by the backend. */
export interface QuestionRules {
  key: string;
  screen: string;
  type: string;
  required: boolean;
  protected: boolean;
  managedList: "SKIN_TYPES" | "SKIN_CONCERNS" | "BEAUTY_GOALS" | null;
  conditionOn: string[];
}

type Person = { id: string; fullName: string } | null;

/** `GET /admin/skin-questionnaire` */
export interface QuestionnaireState {
  current: { version: number; publishedAt: string | null; publishedBy: Person; config: QuestionnaireConfig };
  draft: { revision: number; config: QuestionnaireConfig; updatedAt: string; updatedBy: Person } | null;
  questions: QuestionRules[];
}

export interface QuestionnaireVersion {
  version: number;
  publishedAt: string | null;
  publishedBy: Person;
}

/** The questionnaire as customers see it, with the managed lists filled in. */
export interface QuestionnaireDefinition {
  version: number;
  isDraft?: boolean;
  notice: { version: string; textEn: string; textAr: string };
  screens: Array<
    QuestionnaireTexts & {
      key: string;
      questions: Array<
        QuestionnaireTexts & {
          key: string;
          type: string;
          required: boolean;
          visibleWhen: { question: string; in: string[] } | null;
          options: Array<{ value: string; code: string; labelEn: string; labelAr: string; adultsOnly: boolean }>;
        }
      >;
    }
  >;
}
