import sql from "../db.js";

/**
 * The operator is whoever set the instance up: the first account. Instance-wide
 * credentials (the Cloudflare API token) and the domain-ownership exemption are
 * theirs alone; everyone else has to prove control of a domain. The role is
 * stored, so deleting that account doesn't hand it to the next oldest user.
 */
export async function isOperator(userId: string): Promise<boolean> {
  const [user] = await sql`SELECT is_operator FROM users WHERE id = ${userId}`;
  return user?.is_operator === true;
}
