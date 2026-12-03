import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGameConfig } from '../src/config/game.js';
import { parseLayout } from '../src/setup/layout.js';
import { slugName } from '../src/bot/resolve.js';
import { POSTED_TEXTS, linkChannels, splitMessages } from '../src/setup/postedTexts.js';

const cfg = parseGameConfig(readFileSync('config/game.yml', 'utf8'));
const layout = parseLayout(readFileSync('config/server-layout.yml', 'utf8'), cfg);
const channels = layout.flatMap((cat) => cat.channels).map((ch, i) => ({ id: String(100000000000000000 + i), name: ch.name }));

describe('posted texts (/post-text)', () => {
  for (const name of POSTED_TEXTS) {
    const text = readFileSync(`config/texts/${name}.md`, 'utf8').replace(/\r\n/g, '\n');

    it(`${name}: has a channel to post in`, () => {
      expect(channels.some((ch) => slugName(ch.name) === name)).toBe(true);
    });

    it(`${name}: every #channel becomes a link (no typos in channel names)`, () => {
      expect(linkChannels(text, channels).match(/#\S*│\S*/g) ?? []).toEqual([]);
    });

    it(`${name}: fits in Discord messages of at most 2000 characters`, () => {
      const linked = linkChannels(text, channels);
      const parts = splitMessages(linked);
      for (const p of parts) expect(p.length).toBeLessThanOrEqual(2000);
      expect(parts.join('\n\n')).toBe(linked.trim());
    });
  }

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
