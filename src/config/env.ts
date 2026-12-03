import 'dotenv/config';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0', 'yes', 'no']).transform((v) => v === 'true' || v === '1' || v === 'yes');

const EnvSchema = z
  .object({
    DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),
    DISCORD_CLIENT_ID: z.string().min(1, 'DISCORD_CLIENT_ID is required'),
    DISCORD_GUILD_ID: z.string().min(1, 'DISCORD_GUILD_ID is required'),
    DATABASE_URL: z.string().default('file:./data/bot.db'),
    // external = another verification bot (Security, Double Counter…) posts its own panel and gives the role.
    VERIFICATION_PROVIDER: z.enum(['external', 'captchabot', 'turnstile', 'both']).default('captchabot'),
    PUBLIC_URL: z
      .string()
      .optional()
      .transform((v) => (v ? v.replace(/\/+$/, '') : undefined)),
    WEB_PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    TURNSTILE_SITE_KEY: z.string().optional(),
    TURNSTILE_SECRET_KEY: z.string().optional(),
    AUTO_REGISTER_COMMANDS: bool.default(true),
    GAME_CONFIG_PATH: z.string().default('config/game.yml'),
    SERVER_LAYOUT_PATH: z.string().default('config/server-layout.yml'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  })
  .superRefine((env, ctx) => {
    if (turnstileEnabled(env)) {
      for (const key of ['PUBLIC_URL', 'TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when VERIFICATION_PROVIDER=${env.VERIFICATION_PROVIDER}`,
          });
        }
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | undefined;

/** Parses and validates process.env once. Throws a readable error listing every problem. */
export function env(): Env {
  if (cached) return cached;
  // Treat empty strings in .env as "not set".
  const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ''));
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration (.env):\n${lines.join('\n')}`);
  }
  cached = parsed.data;
  return cached;
}

export const turnstileEnabled = (e: Pick<Env, 'VERIFICATION_PROVIDER'>) =>
  e.VERIFICATION_PROVIDER === 'turnstile' || e.VERIFICATION_PROVIDER === 'both';
