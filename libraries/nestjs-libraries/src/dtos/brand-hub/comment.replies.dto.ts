import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const COMMENT_TONES = [
  'positive',
  'neutral',
  'question',
  'complaint',
  'offensive',
  'spam',
  'sarcasm',
  'sensitive',
] as const;
export type CommentTone = (typeof COMMENT_TONES)[number];

// The tones an organization can choose not to answer
export const SKIPPABLE_TONES = COMMENT_TONES.slice(-5) as CommentTone[];

export const COMMENT_SCOPES = ['all', 'questions'] as const;
export type CommentScope = (typeof COMMENT_SCOPES)[number];

export const MAX_INSTRUCTIONS_LENGTH = 5000;
export const MAX_BLOCKED_ENTRIES = 500;
export const MAX_HANDLE_LENGTH = 100;
export const MAX_EMAIL_LENGTH = 254;

// What BrandDna.commentReplies holds, without its version
export interface CommentReplyRules {
  autoReply: boolean;
  scope: CommentScope;
  instructionsMd: string;
  blockedHandles: string[];
  blockedEmails: string[];
  skipTones: CommentTone[];
}

export const DEFAULT_COMMENT_REPLY_RULES: CommentReplyRules = {
  autoReply: false,
  scope: 'all',
  instructionsMd: '',
  blockedHandles: [],
  blockedEmails: [],
  skipTones: ['offensive', 'spam'],
};

// Handles are stored and compared lower-case, without the leading @
export const normalizeHandle = (handle: string) =>
  handle.trim().replace(/^@/, '').toLowerCase();

// Every field is optional: one that is not sent keeps its stored value
export class CommentRepliesPatchDto {
  @IsOptional()
  @IsBoolean()
  autoReply?: boolean;

  @IsOptional()
  @IsIn(COMMENT_SCOPES)
  scope?: CommentScope;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_INSTRUCTIONS_LENGTH, {
    message: `Use at most ${MAX_INSTRUCTIONS_LENGTH} characters for the instructions.`,
  })
  instructionsMd?: string;

  @IsOptional()
  @IsArray()
  @IsIn(SKIPPABLE_TONES, { each: true })
  skipTones?: CommentTone[];

  // replaces the whole list
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_HANDLE_LENGTH, { each: true })
  blockedHandles?: string[];

  // replaces the whole list
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_EMAIL_LENGTH, { each: true })
  blockedEmails?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_HANDLE_LENGTH, { each: true })
  addBlockedHandles?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_HANDLE_LENGTH, { each: true })
  removeBlockedHandles?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_EMAIL_LENGTH, { each: true })
  addBlockedEmails?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_BLOCKED_ENTRIES)
  @IsString({ each: true })
  @MaxLength(MAX_EMAIL_LENGTH, { each: true })
  removeBlockedEmails?: string[];
}
