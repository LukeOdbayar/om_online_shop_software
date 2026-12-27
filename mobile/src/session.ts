// Where the login is kept on the phone.
// The refresh token goes in the phone's secure storage (Keychain / Keystore).
// The access token stays in memory only.
import * as SecureStore from 'expo-secure-store'

const TOKEN_KEY = 'refresh_token'
const KEEP_KEY = 'keep_logged_in'

let accessToken: string | null = null

export function getAccessToken() {
  return accessToken
}

export function setAccessToken(token: string | null) {
  accessToken = token
}

export async function saveSession(refreshToken: string, keep: boolean) {
  await SecureStore.setItemAsync(TOKEN_KEY, refreshToken)
  await SecureStore.setItemAsync(KEEP_KEY, keep ? '1' : '0')
}

export async function loadSession() {
  const token = await SecureStore.getItemAsync(TOKEN_KEY)
  const keep = (await SecureStore.getItemAsync(KEEP_KEY)) === '1'
  return { token, keep }
}

export async function clearSession() {
  accessToken = null
  await SecureStore.deleteItemAsync(TOKEN_KEY)
  await SecureStore.deleteItemAsync(KEEP_KEY)
}

// The language of the app: 'mn' or 'en'. Stays after logging out.
const LANG_KEY = 'lang'
export const loadLang = () => SecureStore.getItemAsync(LANG_KEY)
export const saveLang = (lang: string) => SecureStore.setItemAsync(LANG_KEY, lang)
