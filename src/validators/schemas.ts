import { z } from 'zod';

export const playerIdParamSchema = z.object({
  playerId: z
    .string()
    .regex(/^[1-9]\d*$/, 'playerId must be a positive integer')
    .transform((val) => Number.parseInt(val, 10)),
});

export const createPlayerSchema = z.object({
  username: z
    .string({ required_error: 'username is required' })
    .trim()
    .min(1, 'username cannot be empty')
    .max(50, 'username must be at most 50 characters'),
  coins: z
    .number({ invalid_type_error: 'coins must be an integer' })
    .int('coins must be an integer')
    .nonnegative('coins must be a non-negative integer')
    .optional()
    .default(0),
});

export const grantItemSchema = z.object({
  itemCode: z
    .string({ required_error: 'itemCode is required' })
    .trim()
    .min(1, 'itemCode cannot be empty')
    .max(64, 'itemCode must be at most 64 characters'),
  quantity: z
    .number({
      required_error: 'quantity is required',
      invalid_type_error: 'quantity must be a positive integer',
    })
    .int('quantity must be a positive integer')
    .positive('quantity must be a positive integer'),
});

export const submitRunSchema = z.object({
  scoreEarned: z
    .number({
      required_error: 'scoreEarned is required',
      invalid_type_error: 'scoreEarned must be a non-negative integer',
    })
    .int('scoreEarned must be a non-negative integer')
    .nonnegative('scoreEarned must be a non-negative integer'),
  coinsEarned: z
    .number({
      required_error: 'coinsEarned is required',
      invalid_type_error: 'coinsEarned must be a non-negative integer',
    })
    .int('coinsEarned must be a non-negative integer')
    .nonnegative('coinsEarned must be a non-negative integer'),
});

export const leaderboardQuerySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (val === undefined || val === '') {
        return 10;
      }
      if (!/^[1-9]\d*$/.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'limit must be a positive integer',
        });
        return z.NEVER;
      }
      const parsed = Number.parseInt(val, 10);
      return Math.min(parsed, 50);
    }),
});
