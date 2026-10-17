// Where the login token lives. "Remember me" keeps it in localStorage (survives
// closing the browser); otherwise it goes in sessionStorage and disappears
// when the tab or browser is closed. Storage can be unavailable (private mode,
// blocked cookies), so every call is guarded.
const KEY = "aas_token";

function read(store) {
  try {
    return store.getItem(KEY);
  } catch {
    return null;
  }
}

export function getToken() {
  return read(window.sessionStorage) || read(window.localStorage);
}

export function setToken(token, remember = true) {
  clearToken();
  try {
    (remember ? window.localStorage : window.sessionStorage).setItem(KEY, token);
  } catch {
    /* no storage: the user stays logged in until the page is reloaded */
  }
}

// A refreshed token (after a password change) stays where the old one was.
export function replaceToken(token) {
  let remembered = true;
  try {
    remembered = !window.sessionStorage.getItem(KEY);
  } catch {
    /* default to remembered */
  }
  setToken(token, remembered);
}

export function clearToken() {
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      store.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}
