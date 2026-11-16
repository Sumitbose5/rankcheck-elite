import { Bot } from 'grammy';
import { handleGetCommand, handleRanksCommand, handleOverallCommand, handleAdminCommand, handleHelpCommand } from './src/bot/commands.js';

const bot = new Bot(process.env.BOT_TOKEN || '');

// Define available commands for the command menu
const commands = [
  {
    command: 'get',
    description: 'Get student marks - /get sem-[num] [roll_number]',
  },
  {
    command: 'ranks',
    description: 'View semester rankings - /ranks sem-[num]',
  },
  {
    command: 'overall',
    description: 'View overall cumulative rankings',
  },
  {
    command: 'help',
    description: 'Show all available commands',
  },
];

// Register commands
bot.command('get', handleGetCommand);
bot.command('ranks', handleRanksCommand);
bot.command('overall', handleOverallCommand);
bot.command('admin', handleAdminCommand);
bot.command('help', handleHelpCommand);

// Handle unknown commands
bot.on('message:text', async (ctx, next) => {
  const text = ctx.message.text;
  if (text?.startsWith('/')) {
    await ctx.reply("❌ Unknown command!");
    return handleHelpCommand(ctx);
  }
  return next();
});

// Set up the command menu when the bot starts
bot.api.setMyCommands(commands);

// Start polling
console.log('🤖 Bot is running in polling mode...');
console.log('💡 Send commands to your bot on Telegram to test:');
console.log('   /get sem-3 <roll_number>');
console.log('   /ranks sem-3');
console.log('   /overall');
console.log('   /help');
console.log('   /admin <key> sem-3 <start_roll> <end_roll>');

bot.start();
