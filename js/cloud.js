// Holds the active cloud connection (null in single-device mode).
let current = null; // { backend, membership, user }
export const setCloud = c => { current = c; };
export const cloud = () => current;

// Random, unguessable token for customer approval links.
export function randomToken(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// The link customers open. Uses the address the app is being served from.
export const approvalUrl = token => location.origin + location.pathname + '#/e/' + token;
