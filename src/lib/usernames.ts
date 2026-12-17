// Usernames are stored as synthetic emails (username@LOGIN_DOMAIN) because Supabase Auth
// identifies users by email. Nobody needs a real mailbox; admins create accounts in the app.
export const LOGIN_DOMAIN = process.env.NEXT_PUBLIC_LOGIN_DOMAIN ?? "teamflow.local";

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,30}$/;

export function toLoginEmail(input: string) {
  const v = input.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@${LOGIN_DOMAIN}`;
}

export function displayUsername(email: string) {
  return email.endsWith(`@${LOGIN_DOMAIN}`) ? email.slice(0, -LOGIN_DOMAIN.length - 1) : email;
}
