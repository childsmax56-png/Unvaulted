import { isSiteFolder } from './_yedits-meta';

// Site owner accounts — always admins, never removable via the DB revoke flow.
export const OWNER_EMAILS = ['vaultgold671@gmail.com', 'childsmax56@gmail.com'];

// Kept for backwards compatibility; prefer isOwnerEmail() for owner checks.
export const OWNER_EMAIL = OWNER_EMAILS[0];

export function isOwnerEmail(email: string | undefined | null): boolean {
  return !!email && OWNER_EMAILS.includes(email.toLowerCase());
}

export interface VGAuthUser {
  id: string;
  username: string;
  email: string;
}

export async function getAuthUser(token: string): Promise<VGAuthUser | null> {
  const authRes = await fetch('https://unvaulted.cc/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!authRes.ok) return null;
  const authData = await authRes.json() as { user?: VGAuthUser };
  return authData.user ?? null;
}

export async function ensureCollaboratorsTable(db: D1Database) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS yeditsgold_collaborators (id TEXT PRIMARY KEY, profile_name TEXT NOT NULL, username TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL, UNIQUE(profile_name, username COLLATE NOCASE))`
  ).run();
}

export async function isYeditsAdmin(db: D1Database, userId: string, email: string): Promise<boolean> {
  if (isOwnerEmail(email)) return true;
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS yeditsgold_admins (user_id TEXT PRIMARY KEY, username TEXT NOT NULL, email TEXT NOT NULL, granted_at TEXT NOT NULL)`
  ).run();
  const row = await db.prepare('SELECT user_id FROM yeditsgold_admins WHERE user_id = ?').bind(userId).first();
  return !!row;
}

async function isCollaborator(db: D1Database, profileName: string, username: string): Promise<boolean> {
  await ensureCollaboratorsTable(db);
  const row = await db.prepare(
    `SELECT id FROM yeditsgold_collaborators WHERE profile_name = ? AND username = ? COLLATE NOCASE`
  ).bind(profileName, username).first();
  return !!row;
}

// True if `user` may edit/delete content under `creatorName`: the site owner,
// a yeditsgold admin, the original creator (username match), anyone with an
// approved claim on the profile, or a collaborator added by the owner/admin.
export async function checkOwnerOrClaim(token: string, creatorName: string, env: Env): Promise<boolean> {
  const user = await getAuthUser(token);
  if (!user) return false;

  if (isOwnerEmail(user.email)) return true;
  if (await isYeditsAdmin(env.DB, user.id, user.email)) return true;
  // Avatars, community images, sheet images and change snapshots share the
  // bucket. A member whose username or claim matches one of those folders must
  // not be able to replace or delete other people's files in it.
  if (isSiteFolder(creatorName)) return false;
  if (user.username.toLowerCase() === creatorName.toLowerCase()) return true;

  const claim = await env.DB.prepare(
    `SELECT user_id FROM yeditsgold_claims WHERE profile_name = ? AND status = 'approved' AND user_id = ?`
  ).bind(creatorName, user.id).first();
  if (claim) return true;

  return isCollaborator(env.DB, creatorName, user.username);
}

// Checks that `token` may add things under `creatorName`, for uploads and new
// comps. A name nobody has claimed is granted to the uploader so they can edit
// what they just made; a name someone else holds is refused.
// Returns an error to send back, or null when it's fine to go ahead.
export async function authorizeCreator(
  token: string, creatorName: string, env: Env,
): Promise<{ error: string; status: number } | null> {
  const user = await getAuthUser(token);
  if (!user) return { error: 'Unauthorized — sign in to UNVAULTED first', status: 401 };
  if (isSiteFolder(creatorName)) return { error: 'That name is reserved. Pick another one.', status: 400 };
  if (user.username.toLowerCase() === creatorName.toLowerCase()) return null;

  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS yeditsgold_claims (id TEXT PRIMARY KEY, profile_name TEXT NOT NULL, user_id TEXT NOT NULL, username TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', claimed_at TEXT NOT NULL, reviewed_at TEXT, UNIQUE(profile_name))`
  ).run();
  if (await checkOwnerOrClaim(token, creatorName, env)) return null;

  const claim = await env.DB.prepare(
    'SELECT username, status FROM yeditsgold_claims WHERE profile_name = ?'
  ).bind(creatorName).first<{ username: string; status: string }>();
  if (claim?.status === 'approved') {
    return { error: `“${creatorName}” belongs to ${claim.username}. Ask them to add you as a collaborator, or use another name.`, status: 403 };
  }
  if (claim) {
    return { error: `“${creatorName}” has a claim waiting for review. Use another name for now.`, status: 403 };
  }
  // People upload under their own username without a claim, so someone else's
  // username isn't up for grabs either.
  const member = await env.DB.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').bind(creatorName).first();
  if (member) return { error: `“${creatorName}” is another member’s username. Use a different name.`, status: 403 };
  // Uploads from before claims existed have a folder but no claim. That creator
  // isn't up for grabs either: the first uploader would get edit and delete
  // rights over all of it. The rightful owner can submit a claim.
  const existing = await env.YEDITS_BUCKET.list({ prefix: `${creatorName}/`, limit: 1 });
  if (existing.objects.length > 0) {
    return { error: `“${creatorName}” already has uploads. If it’s yours, claim the profile; otherwise use another name.`, status: 403 };
  }
  await env.DB.prepare(
    `INSERT INTO yeditsgold_claims (id, profile_name, user_id, username, email, status, claimed_at)
     VALUES (?, ?, ?, ?, ?, 'approved', ?)`
  ).bind(crypto.randomUUID(), creatorName, user.id, user.username, user.email ?? '', new Date().toISOString()).run();
  return null;
}
