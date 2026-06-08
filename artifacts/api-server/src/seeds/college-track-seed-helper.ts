import { db } from "../db";
import {
  trainingTracks,
  trainingModules,
  trackModules,
  trainingModuleSections,
  trainingModuleKeyPoints,
  quizzes,
  quizQuestions,
  quizAnswers,
  moduleQuizzes,
  achievements,
} from "@shared/schema";
import { eq, inArray } from "drizzle-orm";

export interface CollegeSectionDef {
  title: string;
  content: string;
}

export interface CollegeQuizAnswerDef {
  text: string;
  isCorrect: boolean;
}

export interface CollegeQuizQuestionDef {
  id: string;
  text: string;
  explanation: string;
  answers: CollegeQuizAnswerDef[];
}

export interface CollegeQuizDef {
  quizId: string;
  title: string;
  slug: string;
  description: string;
  questions: CollegeQuizQuestionDef[];
}

export interface CollegeModuleDef {
  id: string;
  title: string;
  slug: string;
  description: string;
  category: string;
  sortOrder: number;
  duration: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  instructorName: string;
  instructorTitle: string;
  instructorBio?: string;
  imageUrl?: string;
  sections: CollegeSectionDef[];
  keyPoints: string[];
  quiz: CollegeQuizDef;
}

export interface CollegeAchievementDef {
  name: string;
  description: string;
  type:
    | "module_complete"
    | "track_complete"
    | "quiz_master"
    | "certification_earned"
    | "milestone";
  icon: string;
  color: string;
  points: number;
  criteria: Record<string, unknown>;
}

export interface CollegeTrackDef {
  id: string;
  title: string;
  slug: string;
  description: string;
  department: string;
  estimatedDuration: string;
  difficulty: "beginner" | "intermediate" | "advanced";
  imageUrl?: string;
  modules: CollegeModuleDef[];
  achievements: CollegeAchievementDef[];
}

/**
 * Idempotently seeds a single "college" learning track: the track itself, its
 * modules (with sections + key points), each module's quiz (questions +
 * answers), the track<->module and module<->quiz links, and the track's
 * achievements/badges. Safe to re-run: existing rows for the same ids are
 * cleaned up first, then re-inserted.
 */
export async function seedCollegeTrack(def: CollegeTrackDef): Promise<{
  track: string;
  modules: number;
  quizzes: number;
}> {
  const moduleIds = def.modules.map((m) => m.id);
  const quizIds = def.modules.map((m) => m.quiz.quizId);
  const questionIds = def.modules.flatMap((m) => m.quiz.questions.map((q) => q.id));
  const achievementNames = def.achievements.map((a) => a.name);

  console.log(`[College Seed] Seeding track "${def.title}" (${def.department})...`);

  try {
    if (questionIds.length > 0) {
      await db.delete(quizAnswers).where(inArray(quizAnswers.questionId, questionIds));
    }
    if (quizIds.length > 0) {
      await db.delete(quizQuestions).where(inArray(quizQuestions.quizId, quizIds));
      await db.delete(moduleQuizzes).where(inArray(moduleQuizzes.quizId, quizIds));
      await db.delete(quizzes).where(inArray(quizzes.id, quizIds));
    }
    if (moduleIds.length > 0) {
      await db.delete(trainingModuleSections).where(inArray(trainingModuleSections.moduleId, moduleIds));
      await db.delete(trainingModuleKeyPoints).where(inArray(trainingModuleKeyPoints.moduleId, moduleIds));
      await db.delete(trackModules).where(eq(trackModules.trackId, def.id));
      await db.delete(trainingModules).where(inArray(trainingModules.id, moduleIds));
    }
    if (achievementNames.length > 0) {
      await db.delete(achievements).where(inArray(achievements.name, achievementNames));
    }
    await db.delete(trainingTracks).where(eq(trainingTracks.id, def.id));
  } catch (e: any) {
    console.log(`[College Seed] Cleanup note for ${def.id}:`, e.message?.substring(0, 100));
  }

  await db.insert(trainingTracks).values({
    id: def.id,
    title: def.title,
    slug: def.slug,
    description: def.description,
    department: def.department,
    imageUrl: def.imageUrl,
    totalModules: def.modules.length,
    estimatedDuration: def.estimatedDuration,
    difficulty: def.difficulty,
    isActive: true,
    requiresMembership: true,
  }).onConflictDoNothing();

  for (const mod of def.modules) {
    await db.insert(trainingModules).values({
      id: mod.id,
      title: mod.title,
      slug: mod.slug,
      description: mod.description,
      imageUrl: mod.imageUrl,
      category: mod.category,
      sortOrder: mod.sortOrder,
      duration: mod.duration,
      difficulty: mod.difficulty,
      instructorName: mod.instructorName,
      instructorTitle: mod.instructorTitle,
      instructorBio: mod.instructorBio,
      isInteractive: true,
      hasQuiz: true,
      isActive: true,
      requiresMembership: true,
      roleAccess: ["member", "doctor", "admin"],
    }).onConflictDoNothing();

    await db.insert(trackModules).values({
      trackId: def.id,
      moduleId: mod.id,
      sortOrder: mod.sortOrder,
      isRequired: true,
    }).onConflictDoNothing();

    for (let i = 0; i < mod.sections.length; i++) {
      await db.insert(trainingModuleSections).values({
        moduleId: mod.id,
        title: mod.sections[i].title,
        content: mod.sections[i].content,
        sortOrder: i + 1,
      }).onConflictDoNothing();
    }

    for (let i = 0; i < mod.keyPoints.length; i++) {
      await db.insert(trainingModuleKeyPoints).values({
        moduleId: mod.id,
        point: mod.keyPoints[i],
        sortOrder: i + 1,
      }).onConflictDoNothing();
    }

    const quiz = mod.quiz;
    await db.insert(quizzes).values({
      id: quiz.quizId,
      title: quiz.title,
      slug: quiz.slug,
      description: quiz.description,
      difficulty: "intermediate",
      passingScore: 80,
      questionsCount: quiz.questions.length,
      isActive: true,
      requiresMembership: true,
    }).onConflictDoNothing();

    await db.insert(moduleQuizzes).values({
      moduleId: mod.id,
      quizId: quiz.quizId,
      sortOrder: 1,
      isRequired: true,
    }).onConflictDoNothing();

    for (let qi = 0; qi < quiz.questions.length; qi++) {
      const q = quiz.questions[qi];
      await db.insert(quizQuestions).values({
        id: q.id,
        quizId: quiz.quizId,
        questionText: q.text,
        questionType: "multiple_choice",
        explanation: q.explanation,
        sortOrder: qi + 1,
        points: 1,
        isActive: true,
      }).onConflictDoNothing();

      for (let a = 0; a < q.answers.length; a++) {
        await db.insert(quizAnswers).values({
          questionId: q.id,
          answerText: q.answers[a].text,
          isCorrect: q.answers[a].isCorrect,
          sortOrder: a + 1,
        }).onConflictDoNothing();
      }
    }
  }

  for (const achievement of def.achievements) {
    await db.insert(achievements).values(achievement as any).onConflictDoNothing();
  }

  console.log(`[College Seed] Track "${def.title}" seeded: ${def.modules.length} modules, ${quizIds.length} quizzes.`);
  return { track: def.id, modules: def.modules.length, quizzes: quizIds.length };
}
