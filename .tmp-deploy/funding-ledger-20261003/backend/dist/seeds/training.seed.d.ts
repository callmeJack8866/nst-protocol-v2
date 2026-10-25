/**
 * 培训系统种子数据
 * 运行: npx ts-node src/seeds/training.seed.ts
 */
declare const COURSES_DATA: {
    title: string;
    description: string;
    category: string;
    content: string;
    duration: number;
    xpReward: number;
    isRequired: boolean;
    orderIndex: number;
    isActive: boolean;
}[];
declare const EXAMS_DATA: {
    courseIndex: number;
    title: string;
    questions: {
        question: string;
        options: string[];
        correctAnswer: number;
    }[];
    passingScore: number;
    timeLimit: number;
}[];
declare function seedTrainingData(): Promise<void>;
export { seedTrainingData, COURSES_DATA, EXAMS_DATA };
//# sourceMappingURL=training.seed.d.ts.map