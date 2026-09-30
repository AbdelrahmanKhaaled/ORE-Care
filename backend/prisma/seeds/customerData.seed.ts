import type { PrismaClient } from '../../src/database/prisma.js';
import { generateUuidV7 } from '../../src/common/utils/uuid.js';

export async function seedCustomerData(prisma: PrismaClient) {
  // 1. Fetch customers
  const customers = await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
    take: 15,
  });

  const skinTypes = await prisma.skinType.findMany();
  const skinConcerns = await prisma.skinConcern.findMany();
  const beautyGoals = await prisma.beautyGoal.findMany();
  const products = await prisma.product.findMany({
    where: { status: 'ACTIVE' },
    take: 20,
  });

  if (customers.length === 0 || skinTypes.length === 0 || products.length === 0) {
    console.warn('[seedCustomerData] Prerequisite data not found, skipping');
    return { entity: 'customer_data', processed: 0 };
  }

  let sessionCount = 0;

  for (let i = 0; i < customers.length; i++) {
    const customer = customers[i]!;
    const skinType = skinTypes[i % skinTypes.length]!;
    const concern1 = skinConcerns[i % skinConcerns.length]!;
    const concern2 = skinConcerns[(i + 2) % skinConcerns.length]!;
    const goal1 = beautyGoals[i % beautyGoals.length]!;
    const goal2 = beautyGoals[(i + 1) % beautyGoals.length]!;

    const existingProfile = await prisma.skinProfile.findUnique({
      where: { userId: customer.id },
    });

    if (existingProfile) {
      continue;
    }

    // 1. Create Questionnaire Response
    const responseId = generateUuidV7();
    const ageRanges = ['AGE_18_25', 'AGE_25_35', 'AGE_35_PLUS'] as const;
    const preferences = ['NATURAL', 'PREMIUM', 'SIMPLE_ROUTINE'] as const;

    await prisma.skinQuestionnaireResponse.create({
      data: {
        id: responseId,
        userId: customer.id,
        skinTypeId: skinType.id,
        ageRange: ageRanges[i % 3]!,
        productPreference: preferences[i % 3]!,
        submittedAt: new Date(Date.now() - (i + 5) * 86400000),
        concerns: {
          create: [
            { skinConcernId: concern1.id },
            ...(concern2.id !== concern1.id ? [{ skinConcernId: concern2.id }] : []),
          ],
        },
        goals: {
          create: [
            { beautyGoalId: goal1.id },
            ...(goal2.id !== goal1.id ? [{ beautyGoalId: goal2.id }] : []),
          ],
        },
      },
    });

    // 2. Create AI Analysis Session
    const sessionId = generateUuidV7();
    const sessionDate = new Date(Date.now() - (i + 4) * 86400000);

    await prisma.aiAnalysisSession.create({
      data: {
        id: sessionId,
        userId: customer.id,
        questionnaireResponseId: responseId,
        status: 'COMPLETED',
        provider: 'ore-vision-dermatology-v2',
        modelVersion: 'v2.4.0-prod',
        headlineGoal: `${goal1.name} with ${skinType.name} Care`,
        reportSummary: `Clinical skin telemetry indicates high compatibility for non-comedogenic hydration and barrier reinforcement targeted towards ${concern1.name}.`,
        rawOutput: {
          confidenceScore: 0.94,
          detectedFeatures: [skinType.code, concern1.code],
          diagnosticTimestamp: sessionDate.toISOString(),
        },
        startedAt: sessionDate,
        completedAt: new Date(sessionDate.getTime() + 12000),
        createdAt: sessionDate,
        metrics: {
          create: [
            { metric: 'HYDRATION', score: 68 + (i % 25) },
            { metric: 'BRIGHTNESS', score: 72 + ((i * 3) % 20) },
            { metric: 'PORES', score: 60 + ((i * 2) % 30) },
            { metric: 'SENSITIVITY', score: 40 + ((i * 5) % 45) },
            { metric: 'TEXTURE', score: 75 + (i % 20) },
          ],
        },
      },
    });

    // 3. Create Recommendations
    const recProducts = [
      products[(i * 2) % products.length]!,
      products[(i * 2 + 1) % products.length]!,
      products[(i * 2 + 2) % products.length]!,
    ];

    for (let r = 0; r < recProducts.length; r++) {
      const prod = recProducts[r]!;
      await prisma.aiRecommendation.create({
        data: {
          id: generateUuidV7(),
          sessionId,
          productId: prod.id,
          rank: r + 1,
          matchScore: 98 - r * 4.5,
          reason: `Matches your primary objective of ${goal1.name} for ${skinType.name}.`,
        },
      });
    }

    // 4. Create SkinProfile linking response and session
    await prisma.skinProfile.create({
      data: {
        id: generateUuidV7(),
        userId: customer.id,
        currentResponseId: responseId,
        latestSessionId: sessionId,
      },
    });

    // 5. Create AI Routine
    const routineId = generateUuidV7();
    await prisma.routine.create({
      data: {
        id: routineId,
        userId: customer.id,
        sessionId,
        name: `Custom ${skinType.name} Protocol`,
        isActive: true,
        steps: {
          create: [
            {
              id: generateUuidV7(),
              period: 'MORNING',
              stepOrder: 1,
              stepType: 'CLEANSER',
              productId: recProducts[0]!.id,
              benefitText: 'Gentle morning cleanse to refresh barrier',
            },
            {
              id: generateUuidV7(),
              period: 'MORNING',
              stepOrder: 2,
              stepType: 'MOISTURIZER',
              productId: recProducts[1]!.id,
              benefitText: 'Deep lipid restoration and all-day hydration',
            },
            {
              id: generateUuidV7(),
              period: 'NIGHT',
              stepOrder: 1,
              stepType: 'SERUM',
              productId: recProducts[2]!.id,
              benefitText: 'Active nocturnal renewal targeting pigmentation',
            },
          ],
        },
      },
    });

    sessionCount++;
  }

  return { entity: 'customer_data', processed: sessionCount };
}
