const { z } = require('zod');

const conversationIdParam = z.object({
  id: z.coerce.number().int().positive(),
});

const parseMode = z.object({
  mode: z.enum(['chat', 'tutor', 'quiz', 'flashcards', 'namglish']),
});

const renameBody = z.object({
  title: z.string().trim().min(1, 'Title cannot be empty').max(80),
});

const searchQuery = z.object({
  search: z.string().trim().max(200).optional().default(''),
});

const messageSource = z.object({
  index: z.number().int().positive().max(20).optional(),
  title: z.string().trim().min(1).max(300),
  // http/https only — anything else (javascript:, data:) is rejected outright.
  url: z.string().trim().max(2000).refine(u => /^https?:\/\//i.test(u) && URL.canParse(u), { message: 'Source URL must be a valid http(s) URL' }),
  snippet: z.string().trim().max(1000).optional().default(''),
});

// File uploads (P6). The route uses a per-route body limit; these caps keep
// decoded size inside the configured byte limit (base64 inflates by 4/3).
const attachmentBody = z.object({
  name: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(3).max(120),
  dataBase64: z.string().trim().min(1).max(6_000_000, 'File data exceeds the size limit.'),
});

const attachmentIds = z.array(z.coerce.number().int().positive()).max(4).optional();

const messageBody = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1, 'Message cannot be empty').max(4000),
  reasoning: z.string().max(16000).optional().default(''),
  sources: z.array(messageSource).max(10).optional(),
});

// messageBody + attachment links — used ONLY by the add-message route.
// importBody keeps plain messageBody so legacy imports can't claim files.
const messageCreateBody = messageBody.extend({ attachmentIds });

// Legacy localStorage import payload (one-time migration from the old
// frontend store). Capped at 200 messages per conversation.
const importBody = z.object({
  title: z.string().trim().max(80).optional().default(''),
  messages: z.array(messageBody).min(1).max(200),
});

const chatMessages = z.array(z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(4000),
})).min(1, 'messages must be a non-empty array').max(50)
  .refine(m => m.reduce((sum, m) => sum + m.content.length, 0) <= 32000,
    { message: 'conversation exceeds the 32000 character limit' });

const chatBody = z.object({
  messages: chatMessages,
  model: z.string().trim().min(1).max(120).optional(),
  search: z.boolean().optional().default(false),
  attachmentIds,
  mode: z.enum(['chat', 'tutor', 'quiz', 'flashcards', 'namglish']).optional(),
});

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
const password = z.string().min(8, 'Password must be at least 8 characters').max(200);
const displayName = z.string().trim().min(1).max(60)
  .transform(s => s.replace(/<[^>]*>/g, ''));

const registerBody = z.object({
  email,
  password,
  displayName: displayName.optional(),
});

const loginBody = z.object({
  email,
  password: z.string().min(1).max(200),
});

const changePasswordBody = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: password,
});

const deleteAccountBody = z.object({
  password: z.string().min(1).max(200),
});

const forgotBody = z.object({ email });
const resetPasswordBody = z.object({
  token: z.string().trim().min(10).max(200),
  newPassword: password,
});

const updateMeBody = z.object({ displayName });

// Validate helper: returns { data } or { error: message }.
function parse(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return { data: result.data };
  const msg = result.error.issues.map(i => i.message).join('; ') || 'Invalid input';
  return { error: msg };
}

module.exports = { conversationIdParam, renameBody, searchQuery, messageBody, messageCreateBody, importBody, chatMessages, chatBody,
  attachmentBody, attachmentIds,
  registerBody, loginBody, changePasswordBody, deleteAccountBody, forgotBody, resetPasswordBody, updateMeBody, parse, parseMode };
