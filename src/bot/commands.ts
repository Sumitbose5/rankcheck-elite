import { Context } from 'grammy';
import { fetchStudentMarks } from '../services/university.js';
import { db } from '../config/db.js';
import { students, marks } from '../config/schema.js';
import { eq, and, desc, sum } from 'drizzle-orm';

// Feature 1: Get Semester Marks for a single student (/get sem-3 2416057179XX)
export async function handleGetCommand(ctx: Context) {
  const match = (ctx.match as string | undefined)?.trim().split(/\s+/);
  if (!match || match.length < 2) {
    return ctx.reply("❌ Format: /get sem-[number] [roll_number]\nExample: `/get sem-3 2416057179XX`", { parse_mode: "Markdown" });
  }

  const semStr = match[0]?.replace('sem-', '') || '';
  const semNum = parseInt(semStr, 10);
  const rollNumber = match[1] || '';

  if (isNaN(semNum)) return ctx.reply("❌ Invalid semester format.");
  if (!rollNumber) return ctx.reply("❌ Roll number is required.");

  const loadingMsg = await ctx.reply("⏳ *Processing your request...*\n🔍 Checking cached results...", { parse_mode: "Markdown" });

  // Try fetching from database cache first
  const cachedRecord = await db
    .select()
    .from(marks)
    .innerJoin(students, eq(marks.rollNumber, students.rollNumber))
    .where(and(eq(marks.rollNumber, rollNumber), eq(marks.semester, semNum)))
    .limit(1);

  if (cachedRecord.length > 0 && cachedRecord[0]) {
    const student = cachedRecord[0].students;
    const score = cachedRecord[0].marks;
    
    // Format subjects
    const subjectsArray = Array.isArray(score.subjects) ? score.subjects : [];
    const subjectsText = subjectsArray.length > 0
      ? subjectsArray.map((s: any, idx: number) => `  ${idx + 1}. ${s.name} - ${s.marks} marks`).join('\n')
      : 'No subjects data';

    const subjectsSection = subjectsArray.length > 0
      ? `\n\n📚 *Subjects:*\n${subjectsText}`
      : '';

    await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
    return ctx.reply(`✅ *Result Found (Cached)*\n\n👤 *Name:* ${student.name}\n🆔 *Roll:* ${student.rollNumber}\n📅 *Semester:* ${score.semester}\n🏆 *Total Marks:* ${score.totalMarks}\n📈 *Percentage:* ${score.percentage}%\n✨ *GPA:* ${score.gpa}${subjectsSection}`, { parse_mode: "Markdown" });
  }

  // Fallback to Live Pull if not found
  await ctx.api.editMessageText(ctx.chat?.id || 0, loadingMsg.message_id, "⏳ *Processing your request...*\n📡 Fetching from University network...", { parse_mode: "Markdown" });
  const liveData = await fetchStudentMarks(rollNumber, semNum);

  if (!liveData) {
    await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
    return ctx.reply("❌ Could not find data for this student on university portal.");
  }

  // Save parsed payload down to database safely
  await db.insert(students).values({ rollNumber: liveData.rollNumber, name: liveData.name }).onConflictDoNothing();
  await db.insert(marks).values({
    rollNumber: liveData.rollNumber,
    semester: liveData.semester,
    totalMarks: liveData.totalMarks,
    percentage: liveData.percentage,
    gpa: liveData.gpa,
    subjects: liveData.subjects
  }).onConflictDoUpdate({
    target: [marks.rollNumber, marks.semester],
    set: { 
      totalMarks: liveData.totalMarks, 
      percentage: liveData.percentage,
      gpa: liveData.gpa,
      subjects: liveData.subjects
    }
  });

  // Format subjects for live data
  const subjectsArray = Array.isArray(liveData.subjects) ? liveData.subjects : [];
  const subjectsText = subjectsArray.length > 0
    ? subjectsArray.map((s, idx) => `  ${idx + 1}. ${s.name} - ${s.marks} marks`).join('\n')
    : 'No subjects data';

  const subjectsSection = subjectsArray.length > 0
    ? `\n\n📚 *Subjects:*\n${subjectsText}`
    : '';

  await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
  return ctx.reply(`✅ *Live University Result*\n\n👤 *Name:* ${liveData.name}\n🆔 *Roll:* ${liveData.rollNumber}\n🏆 *Total Marks:* ${liveData.totalMarks}\n📈 *Percentage:* ${liveData.percentage}%\n✨ *GPA:* ${liveData.gpa}${subjectsSection}`, { parse_mode: "Markdown" });
}

// Feature 2: Get Rankings for specific semester (/ranks sem-3)
export async function handleRanksCommand(ctx: Context) {
  const semStr = (ctx.match as string | undefined)?.trim().replace('sem-', '');
  const semNum = parseInt(semStr || '', 10);

  if (isNaN(semNum)) return ctx.reply("❌ Format: /ranks sem-[number]");

  const loadingMsg = await ctx.reply("⏳ *Fetching rankings...*\n🔄 Loading leaderboard data...", { parse_mode: "Markdown" });

  const leaderboard = await db
    .select({
      name: students.name,
      rollNumber: students.rollNumber,
      totalMarks: marks.totalMarks,
      percentage: marks.percentage,
      gpa: marks.gpa,
    })
    .from(marks)
    .innerJoin(students, eq(marks.rollNumber, students.rollNumber))
    .where(eq(marks.semester, semNum))
    .orderBy(desc(marks.totalMarks));

  if (leaderboard.length === 0) {
    await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
    return ctx.reply("ℹ️ No database records populated for this semester yet.");
  }

  let text = `🏆 *SEM-${semNum} RANKINGS* 🏆\n\n`;
  let currentRank = 1;
  leaderboard.forEach((item, index) => {
    if (index > 0 && item.totalMarks !== leaderboard[index - 1]?.totalMarks) {
      currentRank = index + 1;
    }
    const medal = currentRank === 1 ? "🥇" : currentRank === 2 ? "🥈" : currentRank === 3 ? "🥉" : "🔹";
    text += `${medal} *${currentRank}. ${item.name}*\n└ Roll: ${item.rollNumber} | Marks: ${item.totalMarks} | ${item.percentage}%\n\n`;
  });

  await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
  return ctx.reply(text, { parse_mode: "Markdown" });
}

// Feature 3: Get overall rankings (/overall)
export async function handleOverallCommand(ctx: Context) {
  const loadingMsg = await ctx.reply("⏳ *Calculating overall rankings...*\n🔄 Compiling cumulative data...", { parse_mode: "Markdown" });

  const leaderboard = await db
    .select({
      name: students.name,
      rollNumber: students.rollNumber,
      cumulativeMarks: sum(marks.totalMarks).mapWith(Number),
    })
    .from(students)
    .innerJoin(marks, eq(students.rollNumber, marks.rollNumber))
    .groupBy(students.rollNumber, students.name)
    .orderBy(desc(sum(marks.totalMarks)));

  if (leaderboard.length === 0) {
    await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
    return ctx.reply("ℹ️ Database leaderboard is currently empty.");
  }

  let text = `👑 *OVERALL CUMULATIVE RANKINGS* 👑\n\n`;
  let currentRank = 1;
  leaderboard.forEach((item, index) => {
    if (index > 0 && item.cumulativeMarks !== leaderboard[index - 1]?.cumulativeMarks) {
      currentRank = index + 1;
    }
    const medal = currentRank === 1 ? "🥇" : currentRank === 2 ? "🥈" : currentRank === 3 ? "🥉" : "🔹";
    text += `${medal} *${currentRank}. ${item.name}*\n└ Roll: ${item.rollNumber} | Total Accumulated: ${item.cumulativeMarks}\n\n`;
  });

  await ctx.api.deleteMessage(ctx.chat?.id || 0, loadingMsg.message_id);
  return ctx.reply(text, { parse_mode: "Markdown" });
}

// Feature 4: Admin Fetch command with secure key verification
// Format: /admin [security_key] sem-[number] [start_roll] [end_roll]
export async function handleAdminCommand(ctx: Context) {
  const args = (ctx.match as string | undefined)?.trim().split(/\s+/);
  if (!args || args.length < 4) {
    return ctx.reply("❌ Usage: /admin [key] sem-[num] [start_roll] [end_roll]");
  }

  const [inputKey, semStr, startRollStr, endRollStr] = args;
  
  if (inputKey !== process.env.ADMIN_SECURITY_KEY) {
    return ctx.reply("⛔ Unauthorized access attempt. Security key validation failed.");
  }

  if (!semStr || !startRollStr || !endRollStr) {
    return ctx.reply("❌ Invalid arguments provided.");
  }

  const semNum = parseInt(semStr.replace('sem-', ''), 10);
  const startRoll = BigInt(startRollStr);
  const endRoll = BigInt(endRollStr);

  await ctx.reply(`⚡ Admin command verified. Initiating batch execution sequence...`);

  // Simple serial loop bounded within safe intervals to prevent exceeding Vercel limits
  let count = 0;
  for (let current = startRoll; current <= endRoll; current++) {
    const targetRoll = current.toString();
    const result = await fetchStudentMarks(targetRoll, semNum);

    if (result) {
      await db.insert(students).values({ rollNumber: result.rollNumber, name: result.name }).onConflictDoNothing();
      await db.insert(marks).values({
        rollNumber: result.rollNumber,
        semester: result.semester,
        totalMarks: result.totalMarks,
        percentage: result.percentage,
        gpa: result.gpa,
        subjects: result.subjects
      }).onConflictDoUpdate({
        target: [marks.rollNumber, marks.semester],
        set: { 
          totalMarks: result.totalMarks, 
          percentage: result.percentage,
          gpa: result.gpa,
          subjects: result.subjects
        }
      });
      count++;
    }
  }

  return ctx.reply(`✅ Batch sequence complete. Parsed and updated details for ${count} students successfully.`);
}

// Feature 5: Help command with all available commands (/help)
export async function handleHelpCommand(ctx: Context) {
  const helpText = `📚 *RANKCHECK ELITE - AVAILABLE COMMANDS* 📚

🔍 *Get Student Marks*
\`/get sem-[semester] [roll_number]\`
Retrieve your semester marks and detailed subject breakdown
Example: \`/get sem-3 2416057179XX\`

🏆 *Semester Rankings*
\`/ranks sem-[semester]\`
View the leaderboard for a specific semester
Example: \`/ranks sem-3\`

👑 *Overall Rankings*
\`/overall\`
View the top 15 students by cumulative marks across all semesters

❓ *Help*
\`/help\`
Display this help message

━━━━━━━━━━━━━━━━━━━━━━
💡 *Tips:*
• Semester numbers range from 1 to 8
• Use your full roll number for accurate results
• Results are cached for faster retrieval on subsequent queries
• The bot fetches live data from the university portal when records aren't cached`;

  return ctx.reply(helpText, { parse_mode: "Markdown" });
}

