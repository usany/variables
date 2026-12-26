/**
 * Pixel-art lion mascots for the TUI. Each grid cell is one pixel; "." is transparent
 * and any other letter is looked up in the sprite's palette.
 */

type Sprite = {
  description: string;
  // bg: string;
  // eye: string;
  // lid: string;
  // motion: string;
  pal: Record<string, string>;
  grid: string[];
};

export const LIONS = {
  main: {
    description: 'envman - Environment variables management CLI with encrypted storage: '
      + 'file-based editing (get/set/delete, merge, diff, validate) and AES-256-GCM encrypted '
      + 'storage with audit logging, integrity checks and key rotation.',
    // bg: '#FAF9F5', eye: '#141413', lid: 'c', motion: 'bob',
    pal: {
      a: '#7A3B24', b: '#E9B44C', c: '#D97757',
      d: '#FBE9D0', e: '#E07A8A', f: '#141413',
    },
    grid: [
      '................',
      '....aaaaaaaa....',
      '..aabbbbbbbbaa..',
      '.abbbbbbbbbbbba.',
      '.abbccccccccbba.',
      'abbccccccccccbba',
      'abbccEEccEEccbba',
      'abbccccccccccbba',
      'abbccccddccccbba',
      'abbccddeeddccbba',
      'abbcccdffdcccbba',
      '.abbccccccccbba.',
      '..abbccccccbba..',
      '...abbbbbbbba...',
      '....aaaaaaaa....',
      '................',
    ],
  },
} satisfies Record<string, Sprite>;

export type LionName = keyof typeof LIONS;

const RESET = '\x1b[0m';

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/**
 * Renders a sprite as terminal lines using half-block characters, so each text row
 * carries two pixel rows. Transparent pixels show the terminal's own background: a
 * half-block's foreground is only used for a coloured half, never for a transparent one.
 */
export function renderLion(name: LionName = 'main'): string[] {
  const sprite: Sprite = LIONS[name];
  const colour = (ch: string | undefined): string | undefined => {
    const hex = ch === undefined || ch === '.' ? undefined : sprite.pal[ch];
    return hex ? hexToRgb(hex).join(';') : undefined;
  };

  const lines: string[] = [];
  for (let y = 0; y < sprite.grid.length; y += 2) {
    const top = sprite.grid[y] ?? '';
    const bottom = sprite.grid[y + 1] ?? '';
    let line = '';
    for (let x = 0; x < top.length; x++) {
      const t = colour(top[x]);
      const b = colour(bottom[x]);
      if (t && b) line += `\x1b[38;2;${t}m\x1b[48;2;${b}m▀`;
      else if (t) line += `\x1b[38;2;${t}m\x1b[49m▀`;
      else if (b) line += `\x1b[38;2;${b}m\x1b[49m▄`;
      else line += '\x1b[49m ';
    }
    lines.push(line + RESET);
  }
  return lines;
}
