import { pgTable, varchar, integer, real, primaryKey, timestamp, jsonb } from 'drizzle-orm/pg-core';

// 1. Students Table: Holds fixed identity credentials
export const students = pgTable('students', {
    rollNumber: varchar('roll_number', { length: 50 }).primaryKey(), // Using university's string key "rollno"
    name: varchar('name', { length: 150 }).notNull(),               // Maps from "sname"
    collegeName: varchar('college_name', { length: 150 }),          // Maps from "college_name"
    streamName: varchar('stream_name', { length: 150 }),            // Maps from "stream_name"
    createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Marks Table: Tracks distinct performance aggregates per semester
export const marks = pgTable('marks', {
    rollNumber: varchar('roll_number', { length: 50 })
        .references(() => students.rollNumber, { onDelete: 'cascade' })
        .notNull(),
    semester: integer('semester').notNull(),         // Normalized integer representation (e.g., 1, 2, 3)
    totalMarks: integer('total_marks').notNull(),    // Safely computed or parsed aggregate total
    percentage: real('percentage').notNull(),        // Percentage calculated from totalMarks
    gpa: real('gpa').notNull(),                      // Maps from "sgpas"
    resultStatus: varchar('result_status', { length: 50 }), // Maps from "result" (e.g., "Promoted", "Passed")

    // Storing the array: Array<{ name: string; marks: number }>
    subjects: jsonb('subjects').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => ({
    // Composite Primary Key guarantees a student can only have one row per semester
    pk: primaryKey({ columns: [table.rollNumber, table.semester] }),
}));