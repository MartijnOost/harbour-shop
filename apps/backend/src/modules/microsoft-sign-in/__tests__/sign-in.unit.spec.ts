import { beforeEach, describe, expect, it } from "@jest/globals"
import { createSign, generateKeyPairSync } from "node:crypto"
import { microsoftIsOn } from "../../../lib/microsoft-config"
import { cookieOf, knowThisBrowser } from "../../../lib/microsoft-browser"
import { BROWSER_HEADER, MicrosoftSignInService } from "../service"
import { MicrosoftStatements, fingerprint } from "../statement"

const tenant = "11111111-1111-4111-8111-111111111111"
const app = "22222222-2222-4222-8222-222222222222"
const oid = "33333333-3333-4333-8333-333333333333"
const callback_url = "https://api.shop.test/app/login"
const NOW = new Date("2026-12-27T12:00:00Z")
const seconds = NOW.getTime() / 1000

const ours = generateKeyPairSync("rsa", { modulusLength: 2048 })
const other = generateKeyPairSync("rsa", { modulusLength: 2048 })
const text = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url")

/** A statement as Microsoft makes one, signed by the test itself. */
function statement(nonce: string, change: Record<string, unknown> = {}, { key = ours.privateKey, header = {} } = {}) {
  const claims = {
    iss: `https://login.microsoftonline.com/${tenant}/v2.0`,
    tid: tenant, aud: app, oid, nonce, iat: seconds, nbf: seconds, exp: seconds + 3600, ...change,
  }
  const body = `${text({ alg: "RS256", kid: "k1", ...header })}.${text(claims)}`
  return `${body}.${createSign("RSA-SHA256").update(body).sign(key).toString("base64url")}`
}

const keys = (async () =>
  new Response(JSON.stringify({ keys: [{ kid: "k1", ...ours.publicKey.export({ format: "jwk" }) }] }))) as typeof fetch
const statements = (get = keys) => new MicrosoftStatements({ tenant, app, fetch: get, now: () => NOW })

class Tested extends MicrosoftSignInService {
  constructor(get = keys) {
    super({ logger: { info: () => {} } } as never, { tenant, app, callback_url })
    this.statements_ = statements(get)
  }
}

/** What Medusa's Auth Module gives a provider: the logins that are there, and a state that is read once. */
function identities(known: string[] = []) {
  const state = new Map<string, any>()
  const made: unknown[] = []
  return {
    made,
    setState: async (k: string, v: any) => void state.set(k, v),
    getState: async (k: string) => { const v = state.get(k); state.delete(k); return v },
    retrieve: async ({ entity_id }: { entity_id: string }) => {
      if (!known.includes(entity_id)) throw Object.assign(new Error("not there"), { type: "not_found" })
      return { id: "login_1", app_metadata: { user_id: "user_1" } }
    },
    create: async (v: unknown) => { made.push(v); return v },
    update: async (v: unknown) => { made.push(v); return v },
  } as any
}
const account = fingerprint(`${tenant}.${oid}`)
const from = (browser: string) => ({ headers: { [BROWSER_HEADER]: browser } })

async function begin(provider: MicrosoftSignInService, ids: any, extra: object = {}) {
  const { location } = await provider.authenticate({ ...from("browser-a"), ...extra }, ids)
  const ask = new URL(location!).searchParams
  return { ask, state: ask.get("state")!, nonce: ask.get("nonce")! }
}

describe("Microsoft's statement", () => {
  it("gives a fingerprint of the account and nothing else", async () => {
    expect(await statements().read(statement("n"), "n")).toEqual({ account })
  })

  it.each([
    ["another organisation", { tid: app }],
    ["another organisation", { iss: "https://login.microsoftonline.com/common/v2.0" }],
    ["another application", { aud: tenant }],
    ["a statement that is too old or too new", { exp: seconds - 301 }],
    ["a statement that is too old or too new", { nbf: seconds + 301 }],
    ["an answer to another question", { nonce: "m" }],
    ["no account number", { oid: undefined }],
  ])("refuses %s", async (why, change) => {
    expect(await statements().read(statement("n", change), "n")).toEqual({ why })
  })

  it("refuses what Microsoft did not sign", async () => {
    const read = (token: unknown) => statements().read(token, "n")
    expect(await read(statement("n", {}, { key: other.privateKey }))).toEqual({ why: "a wrong signature" })
    expect(await read(statement("n", {}, { header: { alg: "none" } }))).toEqual({ why: "another kind of signature" })
    expect(await read(statement("n", {}, { header: { kid: "k2" } }))).toEqual({ why: "an unknown key" })
    for (const token of [undefined, "", "a.b", { a: 1 }, "a.b.c"]) {
      expect(await read(token)).toHaveProperty("why")
    }
  })
})

describe("signing in to the admin screen", () => {
  let provider: Tested
  beforeEach(() => { provider = new Tested() })

  it("sends the browser to Microsoft and back to our own address, whatever the caller asks", async () => {
    const { ask } = await begin(provider, identities(), { body: { callback_url: "https://elsewhere.test" } })
    expect(ask.get("redirect_uri")).toBe(callback_url)
    expect(ask.get("response_mode")).toBe("fragment")
    expect(ask.get("scope")).toBe("openid profile")
  })

  it("lets in a connected account, once per start", async () => {
    const ids = identities([account])
    const { state, nonce } = await begin(provider, ids)
    const answer = { ...from("browser-a"), body: { state, id_token: statement(nonce) } as any }
    expect(await provider.validateCallback(answer, ids)).toMatchObject({ success: true, authIdentity: { id: "login_1" } })
    expect(await provider.validateCallback(answer, ids)).toMatchObject({ success: false })
  })

  it("keeps an unknown account out and makes nothing for it", async () => {
    const ids = identities()
    const { state, nonce } = await begin(provider, ids)
    const answer = await provider.validateCallback({ ...from("browser-a"), body: { state, id_token: statement(nonce) } as any }, ids)
    expect(answer).toEqual({ success: false, error: "Authentication failed" })
    expect(ids.made).toEqual([])
    await expect(provider.register()).rejects.toThrow()
  })

  it("does not take an answer in another browser, or without one", async () => {
    for (const browser of ["browser-b", ""]) {
      const ids = identities([account])
      const { state, nonce } = await begin(provider, ids)
      expect(await provider.validateCallback({ ...from(browser), body: { state, id_token: statement(nonce) } as any }, ids)).toMatchObject({ success: false })
    }
    expect(await provider.authenticate({}, identities())).toMatchObject({ success: false })
  })

  it("keeps connecting and signing in apart, and connecting to the user who began it", async () => {
    const tries: [string | undefined, string | undefined, boolean][] = [
      ["user_1", "user_1", true], ["user_1", undefined, false], [undefined, "user_1", false], ["user_1", "user_2", false],
    ]
    for (const [began, ends, goes] of tries) {
      const ids = identities([account])
      const { state, nonce } = await begin(provider, ids, { connect: began })
      const answer = await provider.validateCallback({ ...from("browser-a"), connect: ends, body: { state, id_token: statement(nonce) } as any }, ids)
      expect(answer.success).toBe(goes)
      if (goes) expect(answer).toEqual({ success: true, providerData: { account } })
    }
  })

  it("refuses when Microsoft's keys cannot be read", async () => {
    const silent = new Tested((async () => { throw new Error("no answer") }) as never)
    const ids = identities([account])
    const { state, nonce } = await begin(silent, ids)
    expect(await silent.validateCallback({ ...from("browser-a"), body: { state, id_token: statement(nonce) } as any }, ids)).toMatchObject({ success: false })
  })
})

describe("what Microsoft puts in its statement", () => {
  it("has the account number, because the question asks for it", async () => {
    // Microsoft gives `oid` only to an application that asks for "profile" (id token claims reference).
    const provider = new Tested()
    const ids = identities([account])
    const { ask, state, nonce } = await begin(provider, ids)
    const asked = ask.get("scope")!.split(" ")
    const id_token = statement(nonce, asked.includes("profile") ? {} : { oid: undefined })
    expect(await provider.validateCallback({ ...from("browser-a"), body: { state, id_token } as any }, ids)).toMatchObject({ success: true })
  })
})

describe("around it", () => {
  it("is on only where the admin screen stands at the registered address", () => {
    expect(microsoftIsOn("https://shop.test, https://api.shop.test", callback_url)).toBe(true)
    for (const cors of [undefined, "", "http://localhost:9000", "https://api.guest.shop.test", "https://api.shop.test.evil.test"]) {
      expect(microsoftIsOn(cors, callback_url)).toBe(false)
    }
  })

  it("never believes a browser header a caller sends", () => {
    const req: any = { headers: { [BROWSER_HEADER]: "forged", cookie: "a=b; __Host-harbour-microsoft=mine" } }
    const set: any[] = []
    const res: any = { cookie: (...a: any[]) => set.push(a), clearCookie: () => {} }
    knowThisBrowser("answer")(req, res, () => {})
    expect(req.headers[BROWSER_HEADER]).toBe("mine")
    req.headers = { [BROWSER_HEADER]: "forged" }
    knowThisBrowser("answer")(req, res, () => {})
    expect(req.headers[BROWSER_HEADER]).toBe("")
    knowThisBrowser("start")(req, res, () => {})
    expect(req.headers[BROWSER_HEADER]).toBe(set[0][1])
    expect(set[0][2]).toMatchObject({ httpOnly: true, secure: true, sameSite: "strict" })
    expect(cookieOf("x__Host-harbour-microsoft=no", "__Host-harbour-microsoft")).toBe("")
  })
})
