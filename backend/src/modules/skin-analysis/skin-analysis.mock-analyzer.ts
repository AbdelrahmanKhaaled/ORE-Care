import { createHash } from 'node:crypto';

import { AiMetricType } from '../../generated/prisma/enums.js';
import type {
  AnalysisLabel,
  AnalysisMetricScore,
  SkinAnalyzer,
  SkinAnalyzerInput,
  SkinAnalyzerOutput,
} from './skin-analysis.types.js';

const MAX_DETECTED_CONCERNS = 3;

const HEADLINE_BY_METRIC: Record<AiMetricType, string> = {
  HYDRATION: 'Boost hydration',
  BRIGHTNESS: 'Restore radiance',
  PORES: 'Refine pores',
  SENSITIVITY: 'Calm sensitivity',
  TEXTURE: 'Smooth texture',
};

/**
 * Deterministic stand-in for a real skin analysis model: the same image URL, or
 * without one the same questionnaire answers (against the same candidate lists),
 * always yields the same result. It does not fetch or inspect the image.
 */
export function mockSkinAnalyzer(input: SkinAnalyzerInput): SkinAnalyzerOutput {
  if (input.skinTypes.length === 0) {
    throw new Error('No active skin types available for analysis');
  }

  const bytes = createHash('sha256').update(analysisSeed(input)).digest();
  const byte = (index: number) => bytes[index % bytes.length] as number;

  const skinType = input.skinTypes[byte(0) % input.skinTypes.length] as AnalysisLabel;

  const concerns: AnalysisLabel[] = [];
  if (input.concerns.length > 0) {
    const count = 1 + (byte(1) % Math.min(MAX_DETECTED_CONCERNS, input.concerns.length));
    const start = byte(2) % input.concerns.length;
    for (let i = 0; i < count; i++) {
      concerns.push(input.concerns[(start + i) % input.concerns.length] as AnalysisLabel);
    }
  }

  const confidenceScore = (70 + (byte(3) % 29)) / 100;

  const metrics: AnalysisMetricScore[] = Object.values(AiMetricType).map((metric, i) => ({
    metric,
    score: 40 + (byte(4 + i) % 61),
  }));

  const weakest = metrics.reduce((min, current) => (current.score < min.score ? current : min));
  const concernText =
    concerns.length > 0 ? ` with signs of ${concerns.map((c) => c.name.toLowerCase()).join(', ')}` : '';

  return {
    skinType,
    concerns,
    confidenceScore,
    metrics,
    headlineGoal: HEADLINE_BY_METRIC[weakest.metric],
    summary: `Your skin appears ${skinType.name.toLowerCase()}${concernText}.`,
  };
}

function analysisSeed({ imageUrl, questionnaire }: SkinAnalyzerInput): string {
  if (imageUrl) return imageUrl.trim();
  const { skinTypeId, ageRange, productPreference, concernIds, goalIds } = questionnaire;
  const ids = (values: string[]) => [...values].sort().join(',');
  return ['questionnaire', skinTypeId, ageRange, productPreference, ids(concernIds), ids(goalIds)].join('|');
}

export const mockSkinAnalyzerProvider: SkinAnalyzer = {
  provider: 'mock',
  modelVersion: 'mock-v1',
  analyze: async (input) => mockSkinAnalyzer(input),
};
