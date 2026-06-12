import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { students, marks } from "./src/config/schema";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { calculateGPA } from "./src/services/university";

// ==========================================
// SOURCE API
// ==========================================
const SOURCE_API =
    "http://localhost:3000/student/sem1";

// ==========================================
// SUPABASE POSTGRES
// ==========================================
const SUPABASE_DATABASE_URL = process.env.DATABASE_URL!;

// ==========================================
// DRIZZLE
// ==========================================
const pool = new Pool({
    connectionString: SUPABASE_DATABASE_URL,
});

const db = drizzle(pool);

// ==========================================
// TYPES
// ==========================================
type Subject = {
    name: string;
    subjectCode: string;
    marks: string;
};

type StudentRecord = {
    rollNumber: string;
    studentName: string;
    sem: string;
    total_marks: string;
    subjects: Subject[];
    updatedAt?: string;
    class_name?: string;
};

// ==========================================
// HELPERS
// ==========================================
function semesterToNumber(sem: string): number {
    const map: Record<string, number> = {
        I: 1,
        II: 2,
        III: 3,
        IV: 4,
        V: 5,
        VI: 6,
    };

    return map[sem] ?? 0;
}

function calculatePercentage(
    subjects: Array<{ marks: number }>
): number {
    const obtained = subjects.reduce(
        (sum, s) => sum + s.marks,
        0
    );

    // Use 500 as total marks
    const totalPossible = 500;

    return Number(
        ((obtained / totalPossible) * 100).toFixed(2)
    );
}

// ==========================================
// MIGRATION
// ==========================================
export async function migrateSemester1() {
    try {
        console.log("Fetching data from source API...");

        const response = await fetch(SOURCE_API);

        if (!response.ok) {
            throw new Error(
                `API Error: ${response.status}`
            );
        }

        const data = await response.json() as any;

        const records: StudentRecord[] = data.marks;

        console.log(
            `Found ${records.length} students`
        );

        // -----------------------------
        // STUDENTS TABLE
        // -----------------------------
        const studentRows = records.map((record) => ({
            rollNumber: record.rollNumber,
            name: record.studentName,
            collegeName: null,
            streamName: "BCA",
        }));

        await db
            .insert(students)
            .values(studentRows)
            .onConflictDoNothing();

        console.log("Students inserted");

        // -----------------------------
        // MARKS TABLE
        // -----------------------------
        const marksRows = records.map((record) => {
            const subjects = record.subjects.map(
                (subject) => ({
                    name: subject.name,
                    subjectCode: subject.subjectCode,
                    marks: Number(subject.marks),
                })
            );

            const totalMarks = Number(record.total_marks);
            const percentage = calculatePercentage(subjects);
            const gpa = calculateGPA(totalMarks);

            return {
                rollNumber: record.rollNumber,
                semester: semesterToNumber(
                    record.sem
                ),
                totalMarks,
                percentage,
                gpa,
                resultStatus: "Passed",
                subjects,
                updatedAt: record.updatedAt
                    ? new Date(record.updatedAt)
                    : new Date(),
            };
        });

        await db
            .insert(marks)
            .values(marksRows)
            .onConflictDoNothing();

        console.log("Marks inserted");

        console.log(
            `Successfully migrated ${records.length} students`
        );
    } catch (error) {
        console.error(
            "Migration failed:",
            error
        );
    } finally {
        await pool.end();
    }
}


migrateSemester1();