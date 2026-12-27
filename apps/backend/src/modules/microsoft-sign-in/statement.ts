/**
 * Reads Microsoft's signed statement of who somebody is.
 *
 * It counts only when it is signed by Microsoft, for this application, from our
 * own organisation, fresh, and an answer to the question this server asked (the
 * nonce). What comes out is a fingerprint of the account number: no name and no
 * mail address is read or kept. There is no switch to skip a check, also not for
 * a test: a test signs its own statements.
 */
import { createHash, createPublicKey, verify } from "node:crypto"
import { MedusaError } from "@medusajs/framework/utils"

const HOST = "https://login.microsoftonline.com"
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DAY = 24 * 3600e3
/** Seconds a clock may be off. */
const SKEW = 300

export const fingerprint = (value: string) =>
  createHash("sha256").update(value).digest("hex")

type Key = { kid?: string; kty?: string; n?: string; e?: string }
type Options = {
  tenant: string
  app: string
  fetch?: typeof fetch
  now?: () => Date
}
export type Read = { account: string } | { why: string }

const part = (text: string) =>
  JSON.parse(Buffer.from(text, "base64url").toString("utf8"))

export class MicrosoftStatements {
  private keys: { at: number; list: Key[] } | null = null
  private readonly get: typeof fetch
  private readonly now: () => Date

  constructor(private readonly options: Options) {
    this.get = options.fetch ?? ((...args) => fetch(...args))
    this.now = options.now ?? (() => new Date())
  }

  /** Where a browser goes to sign in at Microsoft. */
  address(callbackUrl: string, state: string, nonce: string) {
    const ask = new URLSearchParams({
      client_id: this.options.app,
      response_type: "id_token",
      redirect_uri: callbackUrl,
      // The answer comes back behind the #, which a browser never sends to a server or a log.
      response_mode: "fragment",
      // Without "profile" Microsoft leaves the account number (oid) out of its statement.
      scope: "openid profile",
      state,
      nonce,
    })
    return `${HOST}/${this.options.tenant}/oauth2/v2.0/authorize?${ask}`
  }

  private async keyFor(kid: unknown) {
    const age = this.keys ? this.now().getTime() - this.keys.at : Infinity
    // A new key may appear between two daily looks: an unknown one is looked up again, at most once a minute.
    if (age > DAY || (age > 60e3 && !this.keys?.list.some((k) => k.kid === kid))) {
      const answer = await this.get(
        `${HOST}/${this.options.tenant}/discovery/v2.0/keys`,
        { signal: AbortSignal.timeout(8000) }
      )
      if (!answer.ok) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, `Microsoft's keys: ${answer.status}`)
      }
      const { keys } = (await answer.json()) as { keys?: Key[] }
      this.keys = { at: this.now().getTime(), list: keys ?? [] }
    }
    return this.keys?.list.find((k) => k.kid === kid) ?? null
  }

  async read(token: unknown, nonce: string): Promise<Read> {
    if (typeof token !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
      return { why: "no statement" }
    }
    const [head, body, signature] = token.split(".")
    let header: any, claims: any
    try {
      header = part(head)
      claims = part(body)
    } catch {
      return { why: "an unreadable statement" }
    }
    if (header?.alg !== "RS256" || !claims) {
      return { why: "another kind of signature" }
    }
    const key = await this.keyFor(header.kid)
    if (!key || key.kty !== "RSA") {
      return { why: "an unknown key" }
    }
    const signed = verify(
      "RSA-SHA256",
      Buffer.from(`${head}.${body}`),
      createPublicKey({ key: { kty: key.kty, n: key.n, e: key.e }, format: "jwk" }),
      Buffer.from(signature, "base64url")
    )
    if (!signed) {
      return { why: "a wrong signature" }
    }
    const { tenant, app } = this.options
    const at = this.now().getTime() / 1000
    if (claims.iss !== `${HOST}/${tenant}/v2.0` || claims.tid !== tenant) {
      return { why: "another organisation" }
    }
    if (claims.aud !== app) {
      return { why: "another application" }
    }
    if (!(Number(claims.exp) > at - SKEW) || !(Number(claims.nbf ?? claims.iat) < at + SKEW)) {
      return { why: "a statement that is too old or too new" }
    }
    if (typeof claims.nonce !== "string" || claims.nonce !== nonce) {
      return { why: "an answer to another question" }
    }
    if (!UUID.test(claims.oid ?? "")) {
      return { why: "no account number" }
    }
    return { account: fingerprint(`${tenant}.${claims.oid.toLowerCase()}`) }
  }
}
