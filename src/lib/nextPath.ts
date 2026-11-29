// Where to send someone after signing in or up, from a ?next= parameter.
// Only paths inside this app that are worth returning to (an invite or a
// duel) are allowed, so the parameter can't be used to bounce people to
// another site ("//evil.example", "https://…", "/\evil").

const ALLOWED = /^\/(g|d)\/[A-Za-z0-9_-]{4,32}$/;

export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return ALLOWED.test(raw) ? raw : null;
}
