import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normName, slugName } from '../src/bot/resolve.js';
import { parseGameConfig } from '../src/config/game.js';
import {
  accessOverwrites,
  fillSlots,
  filterPerms,
  isAscending,
  matchExisting,
  missingBotChannels,
  parseLayout,
} from '../src/setup/layout.js';
import { ticketThreadName } from '../src/support/tickets.js';

const cfg = parseGameConfig(readFileSync('config/game.yml', 'utf8'));
const layoutText = readFileSync('config/server-layout.yml', 'utf8');
const layout = parseLayout(layoutText, cfg);
const allNames = layout.flatMap((c) => c.channels.map((ch) => ch.name));

describe('config/server-layout.yml', () => {
  it('creates every channel the bot uses', () => {
    expect(missingBotChannels(layout, cfg)).toEqual([]);
  });

  it('a bot channel set to "" in game.yml is switched off: not required, and refused if listed', () => {
    const off = { ...cfg, channels: { ...cfg.channels, support: '' } };
    const withoutSupport = layout.map((c) => ({ ...c, channels: c.channels.filter((ch) => ch.key !== 'support') }));
    expect(missingBotChannels(withoutSupport, off)).toEqual([]);
    const on = { ...cfg, channels: { ...cfg.channels, support: '🎫│support-ticket' } };
    expect(missingBotChannels(withoutSupport, on)).toEqual(['support']);
    const listed = 'categories:\n  - name: "X"\n    channels:\n      - key: support\n';
    expect(() => parseLayout(listed, off)).toThrow(/switched off/);
  });

  it('contains every channel named in drops and hearts', () => {
    for (const name of [...cfg.drops.channels, ...cfg.hearts.channels]) expect(allNames).toContain(name);
  });

  it('takes bot channel names from game.yml and inherits category access', () => {
    const start = layout.find((c) => c.name === '📌 START HERE')!;
    const signup = start.channels.find((ch) => ch.key === 'registration')!;
    expect(signup.name).toBe(cfg.channels.registration);
    expect(signup.access).toBe('readonly');
    const staff = layout.find((c) => c.name === '🔒 STAFF')!;
    expect(staff.channels.find((ch) => ch.key === 'modLog')!.access).toBe('mods');
  });

  it('keeps the old name of a renamed category so /setup-server renames it', () => {
    const table = layout.find((c) => c.name === '♠️ THE TABLE')!;
    expect(table.formerly).toContain('🃏 THE TABLE');
    expect(table.channels.map((ch) => ch.key)).toEqual(['cards', 'arcade', 'hallOfFame']);
  });

  it('makes suggestions and bug reports forums with tags', () => {
    const feedback = layout.flatMap((c) => c.channels).filter((ch) => ch.key === 'suggestions' || ch.key === 'bugReports');
    expect(feedback).toHaveLength(2);
    for (const ch of feedback) {
      expect(ch.type).toBe('forum');
      expect(ch.tags.length).toBeGreaterThan(0);
    }
  });

  it('rejects a channel with both name and key, and duplicates', () => {
    expect(() => parseLayout('categories:\n  - channels:\n      - { name: a, key: cards }\n', cfg)).toThrow(
      /either "name" or "key"/,
    );
    expect(() => parseLayout('categories:\n  - channels:\n      - { name: a }\n      - { name: a }\n', cfg)).toThrow(
      /listed twice/,
    );
    expect(() => parseLayout('categories:\n  - channels:\n      - { name: a, access: secret }\n', cfg)).toThrow(/access/);
  });
});

describe('accessOverwrites', () => {
  const find = (list: ReturnType<typeof accessOverwrites>, role: string) => list.find((o) => o.role === role)?.perms;

  it('verify: visible before verification only, nobody writes', () => {
    const o = accessOverwrites('verify', 'text');
    expect(find(o, 'everyone')).toMatchObject({ ViewChannel: true, SendMessages: false });
    expect(find(o, 'verified')).toEqual({ ViewChannel: false });
  });

  it('readonly: members read, team and moderators write', () => {
    const o = accessOverwrites('readonly', 'text');
    expect(find(o, 'everyone')?.SendMessages).toBe(false);
    expect(find(o, 'team')?.SendMessages).toBe(true);
    expect(find(o, 'moderator')?.SendMessages).toBe(true);
  });

  it('support: members only write in their ticket thread, team sees all tickets', () => {
    const o = accessOverwrites('support', 'text');
    expect(find(o, 'everyone')).toMatchObject({ SendMessages: false, SendMessagesInThreads: true, CreatePrivateThreads: false });
    expect(find(o, 'team')?.ManageThreads).toBe(true);
  });

  it('private areas hide from everyone and open to their roles', () => {
    const vip = accessOverwrites('vip', 'text');
    expect(find(vip, 'everyone')).toEqual({ ViewChannel: false });
    expect(vip.filter((o) => o.perms.ViewChannel).map((o) => o.role)).toEqual(['vip', 'team', 'founder']);
    const creators = accessOverwrites('creators', 'text');
    expect(creators.filter((o) => o.perms.ViewChannel).map((o) => o.role)).toEqual(['creator', 'team', 'founder']);
    expect(
      accessOverwrites('mods', 'text')
        .filter((o) => o.perms.ViewChannel)
        .map((o) => o.role),
    ).toEqual(['moderator', 'founder']);
    expect(accessOverwrites('public', 'text')).toEqual([]);
  });

  it('voice permissions only on voice channels and categories', () => {
    expect(find(accessOverwrites('vip', 'text'), 'vip')?.Connect).toBeUndefined();
    expect(find(accessOverwrites('vip', 'voice'), 'vip')?.Connect).toBe(true);
    expect(find(accessOverwrites('vip', 'category'), 'vip')?.Connect).toBe(true);
  });

  it('filterPerms drops what the bot lacks and remembers it', () => {
    const missing = new Set<string>();
    const out = filterPerms({ ViewChannel: true, ManageThreads: true }, (p) => p === 'ViewChannel', missing);
    expect(out).toEqual({ ViewChannel: true });
    expect([...missing]).toEqual(['ManageThreads']);
  });
});

describe('channel name matching', () => {
  it('normalizes emoji variation selectors and case', () => {
    expect(normName('#🛡️│Team-Chat')).toBe(normName('🛡│team-chat'));
  });

  it('slug keeps only letters, digits and dashes', () => {
    expect(slugName('✅│verify')).toBe('verify');
    expect(slugName('🎁│rewards-signup')).toBe('rewards-signup');
    expect(slugName('🔊│lounge')).toBe('lounge');
    expect(slugName('✅')).toBe('');
  });
});

describe('tickets', () => {
  it('thread names fit the 100 character limit', () => {
    expect(ticketThreadName('brunna')).toBe('ticket-brunna');
    expect(ticketThreadName('x'.repeat(200))).toHaveLength(100);
  });
});

describe('upgrading a server built by an older setup', () => {
  const old = [
    { name: 'verify', kind: 'text' },
    { name: 'suggestions', kind: 'text' },
    { name: 'general', kind: 'text' },
    { name: 'General', kind: 'voice' },
    { name: '✅│verify', kind: 'text' },
  ];
  const text = (c: { kind: string }) => c.kind === 'text';
  const forum = (c: { kind: string }) => c.kind === 'forum';

  it('prefers an exact name match', () => {
    expect(matchExisting(old, '✅│verify', text)).toBe(old[4]);
  });

  it('reuses an old channel without emoji when it is the right type', () => {
    expect(matchExisting(old, '💬│general', text)).toBe(old[2]);
    expect(matchExisting(old.slice(0, 4), '✅│verify', text)).toBe(old[0]);
  });

  it('does not reuse an old text channel for a forum', () => {
    expect(matchExisting(old, '💡│suggestions', forum)).toBeUndefined();
  });

  it('checks channel order', () => {
    expect(isAscending([0, 1, 5])).toBe(true);
    expect(isAscending([0, 2, 1])).toBe(false);
    expect(isAscending([1, 1])).toBe(false);
  });

  it('orders roles inside the slots they already use, other roles stay put', () => {
    // bottom → top; old roles are above the new ones, "Captcha" belongs to another bot
    const all = ['Team', 'Founder', 'Captcha', 'Verified', 'Moderator'];
    const wanted = ['Founder', 'Moderator', 'Team', 'Verified']; // top → bottom
    expect(fillSlots(all, wanted)).toEqual(['Verified', 'Team', 'Captcha', 'Moderator', 'Founder']);
    expect(fillSlots(['Verified', 'Captcha', 'Team', 'Founder'], ['Founder', 'Team', 'Verified'])).toBeUndefined();
  });
});
