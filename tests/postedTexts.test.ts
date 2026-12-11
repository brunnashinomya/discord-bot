import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGameConfig } from '../src/config/game.js';
import { parseLayout } from '../src/setup/layout.js';
import { slugName } from '../src/bot/resolve.js';
import { POSTED_TEXTS, TEXT_VERSIONS, linkChannels, readText, splitMessages, textPath } from '../src/setup/postedTexts.js';

const cfg = parseGameConfig(readFileSync('config/game.yml', 'utf8'));
const layout = parseLayout(readFileSync('config/server-layout.yml', 'utf8'), cfg);
const channels = layout.flatMap((cat) => cat.channels).map((ch, i) => ({ id: String(100000000000000000 + i), name: ch.name }));

describe('posted texts (/post-text)', () => {
  for (const name of POSTED_TEXTS) {
    it(`${name}: has a channel to post in`, () => {
      expect(channels.some((ch) => slugName(ch.name) === name)).toBe(true);
    });

    for (const version of TEXT_VERSIONS) {
      const { text } = readText(name, version);

      it(`${name} (${version}): every #channel becomes a link (no typos in channel names)`, () => {
        expect(linkChannels(text, channels).match(/#\S*│\S*/g) ?? []).toEqual([]);
      });

      it(`${name} (${version}): fits in Discord messages of at most 2000 characters`, () => {
        const linked = linkChannels(text, channels);
        const parts = splitMessages(linked);
        for (const p of parts) expect(p.length).toBeLessThanOrEqual(2000);
        expect(parts.join('\n\n')).toBe(linked.trim());
      });
    }

    it(`${name} (bot-off): sends nobody to a bot channel or a bot command`, () => {
      const { text } = readText(name, 'bot-off');
      const botChannels = [cfg.channels.cards, cfg.channels.arcade, cfg.channels.hallOfFame, cfg.channels.registration];
      for (const ch of botChannels) expect(text).not.toContain(`#${ch}`);
      expect(text).not.toMatch(/\{prefix\}|\/register|\/unregister|cards-rules/);
    });
  }

  it('bot-off falls back to the bot-on file when there is none', () => {
    const { text, fallback } = readText('responsible-gaming', 'bot-off');
    expect(fallback).toBe(true);
    expect(text).toBe(readText('responsible-gaming', 'bot-on').text);
    expect(readText('welcome', 'bot-off').fallback).toBe(false);
    expect(textPath('rules', 'bot-off')).toBe('config/texts/bot-off/rules.md');
    expect(textPath('rules', 'bot-on')).toBe('config/texts/rules.md');
  });

  it('splits only between paragraphs', () => {
    expect(splitMessages('aaa\n\nbbb\n\nccc', 8)).toEqual(['aaa\n\nbbb', 'ccc']);
    expect(() => splitMessages('x'.repeat(10), 5)).toThrow();
  });

  it('links the longest channel name first', () => {
    expect(
      linkChannels('#a-b and #a', [
        { id: '1', name: 'a' },
        { id: '2', name: 'a-b' },
      ]),
    ).toBe('<#2> and <#1>');
  });
});
