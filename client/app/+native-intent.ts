import { expo } from "../app.json";

export function redirectSystemPath({ path }: { path: string }) {
  // Better Auth's browser session consumes the callback. Its private cookie
  // must never enter the Expo Router history or replace the sign-in screen.
  if (path.split(/[?#]/, 1)[0] === `${expo.scheme}://auth/callback`)
    return null;
  return path;
}
