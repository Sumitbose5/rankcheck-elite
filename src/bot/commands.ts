import { Context } from 'grammy';
import { fetchStudentMarks } from '../services/university.js';
import { db } from '../config/db.js';
import { students, marks } from '../config/schema.js';
import { eq, and, desc, sum } from 'drizzle-orm';

// Track processed admin commands to prevent duplicates (in-memory, per instance)
const processedAdminCommands = new Set<string>();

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
      currentRank++;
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
      currentRank++;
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

  // Parse semester
  const semNum = parseInt(semStr.replace('sem-', ''), 10);
  if (isNaN(semNum)) {
    return ctx.reply("❌ Invalid semester format. Use: sem-[number]");
  }

  // Parse roll numbers
  let startRoll: number;
  let endRoll: number;

  try {
    startRoll = parseInt(startRollStr, 10);
    endRoll = parseInt(endRollStr, 10);
    
    if (isNaN(startRoll) || isNaN(endRoll)) {
      return ctx.reply("❌ Invalid roll number format. Roll numbers must be numeric.");
    }

    if (startRoll > endRoll) {
      return ctx.reply("❌ Start roll number cannot be greater than end roll number.");
    }

    // Prevent excessively large batch operations
    if (endRoll - startRoll > 10000) {
      return ctx.reply("❌ Batch size too large. Maximum 10000 students per batch.");
    }
  } catch (error) {
    return ctx.reply("❌ Error parsing roll numbers.");
  }

  // Create a unique ID for this admin command to prevent duplicate processing
  const commandId = `${ctx.chat?.id}-${ctx.message?.message_id}-${semNum}-${startRoll}-${endRoll}`;
  
  if (processedAdminCommands.has(commandId)) {
    console.log(`Duplicate admin command detected: ${commandId}`);
    return; // Silently ignore duplicate
  }
  
  // Mark this command as being processed
  processedAdminCommands.add(commandId);
  
  // Clean up old entries after 5 minutes to prevent memory leak
  setTimeout(() => {
    processedAdminCommands.delete(commandId);
  }, 5 * 60 * 1000);

  const chatId = ctx.chat?.id || 0;
  const totalToFetch = endRoll - startRoll + 1;

  // Create initial progress message
  let progressMsg;
  try {
    progressMsg = await ctx.reply(`⚡ *Admin Batch Processing Started*\n\n📊 Total students to fetch: ${totalToFetch}\n📈 Processing: 0/${totalToFetch}\n⏱️ Time: 0s`, { parse_mode: "Markdown" });
  } catch (error) {
    console.error('Error creating progress message:', error);
    processedAdminCommands.delete(commandId);
    return ctx.reply("❌ Failed to initialize batch processing. Try again.");
  }

  let count = 0;
  let errors = 0;
  const startTime = Date.now();
  let lastUpdateTime = startTime;
  const updateInterval = 3000; // Update progress every 3 seconds
  const maxExecutionTime = 50000; // 50 seconds max (Vercel timeout is 60s, leave buffer)

  try {
    for (let current = startRoll; current <= endRoll; current++) {
      // Check if we're approaching the execution time limit
      const elapsed = Date.now() - startTime;
      if (elapsed > maxExecutionTime) {
        const remaining = endRoll - current + 1;
        await ctx.api.editMessageText(
          chatId,
          progressMsg.message_id,
          `⚠️ *Batch Processing Timeout*\n\n📊 Total: ${totalToFetch}\n✅ Processed: ${count}/${totalToFetch}\n❌ Errors: ${errors}\n⏭️ Remaining: ${remaining}\n⏱️ Time: ${Math.floor(elapsed / 1000)}s\n\n_Server timeout reached. Run command again with range ${current}-${endRoll} to continue._`,
          { parse_mode: "Markdown" }
        );
        processedAdminCommands.delete(commandId);
        return;
      }

      const targetRoll = current.toString();
      
      try {
        // Fetch student marks with timeout protection (reduced to 7 seconds)
        let result;
        try {
          result = await Promise.race([
            fetchStudentMarks(targetRoll, semNum),
            new Promise((_, reject) => 
              setTimeout(() => reject(new Error('Fetch timeout')), 7000)
            )
          ]) as any;
        } catch (fetchError) {
          console.error(`Fetch error for roll ${targetRoll}:`, fetchError);
          errors++;
          continue;
        }

        if (result) {
          try {
            await db.insert(students).values({ 
              rollNumber: result.rollNumber, 
              name: result.name 
            }).onConflictDoNothing();
          } catch (insertError) {
            console.error(`Student insert error for ${result.rollNumber}:`, insertError);
            errors++;
            continue;
          }

          try {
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
          } catch (updateError) {
            console.error(`Marks insert/update error for ${result.rollNumber}:`, updateError);
            errors++;
          }
        }
      } catch (loopError) {
        console.error(`Iteration error at roll ${current}:`, loopError);
        errors++;
      }

      // Update progress message every 3 seconds
      const now = Date.now();
      if (now - lastUpdateTime >= updateInterval) {
        const elapsedSeconds = Math.floor((now - startTime) / 1000);
        const processed = current - startRoll + 1;
        const progressPercentage = Math.round((processed / totalToFetch) * 100);
        
        try {
          await ctx.api.editMessageText(
            chatId,
            progressMsg.message_id,
            `⚡ *Admin Batch Processing*\n\n📊 Total: ${totalToFetch}\n✅ Processed: ${count}/${totalToFetch} (${progressPercentage}%)\n❌ Errors: ${errors}\n⏱️ Time: ${elapsedSeconds}s`,
            { parse_mode: "Markdown" }
          );
          lastUpdateTime = now;
        } catch (updateError) {
          console.error('Error updating progress:', updateError);
        }
      }

      // Small delay between requests
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    // Final completion message
    const totalTime = Math.floor((Date.now() - startTime) / 1000);
    try {
      await ctx.api.editMessageText(
        chatId,
        progressMsg.message_id,
        `✅ *Batch Processing Complete*\n\n📊 Total: ${totalToFetch}\n✅ Successfully processed: ${count}/${totalToFetch}\n❌ Errors: ${errors}\n⏱️ Total time: ${totalTime}s`,
        { parse_mode: "Markdown" }
      );
    } catch (finalError) {
      console.error('Error updating final message:', finalError);
      await ctx.api.sendMessage(chatId, `✅ Batch processing complete. Processed: ${count}/${totalToFetch}, Errors: ${errors}, Time: ${totalTime}s`);
    }
  } catch (error) {
    console.error('Admin command error:', error);
    try {
      await ctx.api.editMessageText(
        chatId,
        progressMsg.message_id,
        `❌ *Batch Processing Failed*\n\n✅ Processed: ${count}/${totalToFetch}\n❌ Errors: ${errors}\n\n_Error: ${error instanceof Error ? error.message : 'Unknown error'}_`,
        { parse_mode: "Markdown" }
      );
    } catch (editError) {
      console.error('Error editing failure message:', editError);
      await ctx.api.sendMessage(chatId, `❌ Batch processing failed. Processed: ${count}/${totalToFetch}`);
    }
  } finally {
    // Clean up the processed command tracking
    processedAdminCommands.delete(commandId);
  }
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
View the students cumulative marks across all semesters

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
