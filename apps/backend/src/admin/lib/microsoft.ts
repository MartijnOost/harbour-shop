/** What the two Microsoft screens share: the sign-in page and the profile. */

/**
 * Which start in this tab was for connecting an account. Somebody who turns back at
 * Microsoft and signs in later has another start, so that answer signs in.
 */
const CONNECTING = "harbour-microsoft-connecting"
export const connecting = {
  begin: (location: string) =>
    sessionStorage.setItem(CONNECTING, new URL(location).searchParams.get("state") ?? ""),
  end: (state: string | null) => {
    const was = !!state && sessionStorage.getItem(CONNECTING) === state
    sessionStorage.removeItem(CONNECTING)
    return was
  },
}

/** Says after the change of page what was done. */
const SAID = "harbour-microsoft-said"
export type Said = { ok: boolean; text: string }
export const said = {
  keep: (message: Said) => sessionStorage.setItem(SAID, JSON.stringify(message)),
  take: (): Said | null => {
    const kept = sessionStorage.getItem(SAID)
    sessionStorage.removeItem(SAID)
    return kept ? JSON.parse(kept) : null
  },
}

export async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const answer = await fetch(path, {
    method,
    credentials: "include",
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await answer.json().catch(() => ({}))
  if (!answer.ok) {
    throw new Error(data.message ?? "The shop did not answer.")
  }
  return data as T
}
