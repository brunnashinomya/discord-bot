import type { Command } from '../bot/commands.js';
import { registerComponentHandlers as registerRegistration } from '../members/registration.js';
import { registerTicketHandlers } from '../support/tickets.js';
import { registerVerifyHandlers } from '../verification/panel.js';
import { cardListCommand, cardsCommand } from './cards.js';
import {
  blackjackCommand,
  coinflipCommand,
  highcardCommand,
  playsCommand,
  registerGameComponents,
  rouletteCommand,
  rpsCommand,
  slotsCommand,
} from './games.js';
import { cardsRulesCommand, makeHelpCommand } from './info.js';
import { cardsAllTimeCommand, cardsTableCommand, hallOfFameCommand, profileCommand } from './leaderboards.js';
import {
  cardsRulesEditCommand,
  cardsRulesResetCommand,
  dropCardCommand,
  economyStatsCommand,
  exportPlayersCommand,
  giveCardCommand,
  registerModerationComponents,
  resetCardsCommand,
  setupServerCommand,
  postTextCommand,
} from './moderation.js';
import { registerCommand, unregisterCommand } from './player.js';
import { STATS_COMMANDS } from './stats.js';

export const ALL_COMMANDS: Command[] = [
  cardsCommand,
  cardListCommand,
  cardsTableCommand,
  cardsAllTimeCommand,
  profileCommand,
  hallOfFameCommand,
  cardsRulesCommand,
  registerCommand,
  unregisterCommand,
  rouletteCommand,
  slotsCommand,
  blackjackCommand,
  rpsCommand,
  coinflipCommand,
  highcardCommand,
  playsCommand,
  giveCardCommand,
  dropCardCommand,
  exportPlayersCommand,
  resetCardsCommand,
  economyStatsCommand,
  cardsRulesEditCommand,
  cardsRulesResetCommand,
  setupServerCommand,
  postTextCommand,
  ...STATS_COMMANDS,
];
ALL_COMMANDS.push(makeHelpCommand(() => ALL_COMMANDS));

/** name and aliases -> command */
export function commandMap(): Map<string, Command> {
  const map = new Map<string, Command>();
  for (const c of ALL_COMMANDS) {
    for (const n of [c.name, ...(c.aliases ?? [])]) {
      if (map.has(n)) throw new Error(`Duplicate command name or alias: ${n}`);
      map.set(n, c);
    }
  }
  return map;
}

export function registerAllComponentHandlers(): void {
  registerRegistration();
  registerVerifyHandlers();
  registerModerationComponents();
  registerGameComponents();
  registerTicketHandlers();
}
