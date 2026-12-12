/**
 * Password rules mirrored from the backend (`internal/auth/password_policy.go`).
 * They apply when a password is set (first-run setup, user creation, password
 * reset), never at login, so older accounts keep working.
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 64;
// bcrypt only accepts 72 bytes; multi-byte characters can reach it first.
const MAX_PASSWORD_BYTES = 72;

/** Placeholder for fields that set a new password; login fields stay empty. */
export const NEW_PASSWORD_PLACEHOLDER = `至少 ${MIN_PASSWORD_LENGTH} 位`;

/** Returns an error message for a non-empty password that the backend rejects. */
export function validatePassword(password: string): string {
  if (password.length === 0) return "";
  // Count characters (code points) the way the backend does, not UTF-16 units.
  const length = Array.from(password).length;
  if (length < MIN_PASSWORD_LENGTH) return `密码至少 ${MIN_PASSWORD_LENGTH} 位`;
  if (length > MAX_PASSWORD_LENGTH || new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return "密码过长";
  }
  return "";
}
