/**
 * The Microsoft button of the admin screen, as a provider of Medusa's Auth Module.
 *
 * Somebody gets in only when their Microsoft account was connected to a shop login
 * before, by the person who was signed in with that login (POST /admin/harbour/microsoft).
 * This provider never makes a login or a user: a shop user without a team may do
 * everything, so an unknown account must stay outside.
 */
import { randomBytes } from "node:crypto"
import type {
  AuthIdentityProviderService,
  AuthenticationInput,
  AuthenticationResponse,
  Logger,
} from "@medusajs/framework/types"
import { AbstractAuthModuleProvider, MedusaError } from "@medusajs/framework/utils"
import { MicrosoftStatements, fingerprint } from "./statement"

export type MicrosoftOptions = { tenant: string; app: string; callback_url: string }

/**
 * What our own server adds to a call. `browser` ties the answer to the browser that
 * asked; `connect` is the user who is connecting an account. The public sign-in
 * route passes only fixed parts of a request on, so nobody outside can send `connect`.
 */
export type MicrosoftInput = AuthenticationInput & { browser?: string; connect?: string }
type Started = { nonce: string; browser: string; connect: string | null }

/** The header in which our middleware hands over the browser's cookie (api/middlewares.ts). */
export const BROWSER_HEADER = "x-harbour-browser"
const MINUTES = 10
const REFUSED = "Authentication failed"

export class MicrosoftSignInService extends AbstractAuthModuleProvider {
  static identifier = "microsoft"
  static DISPLAY_NAME = "Microsoft"

  protected readonly logger_: Logger
  protected readonly options_: MicrosoftOptions
  protected statements_: MicrosoftStatements

  static validateOptions(options: Record<string, unknown>) {
    for (const name of ["tenant", "app", "callback_url"]) {
      if (!options[name]) {
        throw new MedusaError(MedusaError.Types.INVALID_DATA, `Microsoft sign-in needs the option "${name}"`)
      }
    }
  }

  constructor({ logger }: { logger: Logger }, options: MicrosoftOptions) {
    // @ts-ignore the base class reads its arguments itself
    super(...arguments)
    this.logger_ = logger
    this.options_ = options
    this.statements_ = new MicrosoftStatements(options)
  }

  async register(): Promise<AuthenticationResponse> {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "A Microsoft account is connected to a shop login that is already there.")
  }

  private browserOf(data: MicrosoftInput) {
    return data.browser ?? data.headers?.[BROWSER_HEADER] ?? ""
  }

  /** Sends the browser to Microsoft. The address to come back to is ours and never the caller's. */
  async authenticate(data: MicrosoftInput, identities: AuthIdentityProviderService): Promise<AuthenticationResponse> {
    const browser = this.browserOf(data)
    if (!browser) {
      return { success: false, error: REFUSED }
    }
    const state = randomBytes(24).toString("base64url")
    const nonce = randomBytes(24).toString("base64url")
    const started: Started = { nonce, browser: fingerprint(browser), connect: data.connect ?? null }
    await identities.setState(state, started, MINUTES * 60)
    return { success: true, location: this.statements_.address(this.options_.callback_url, state, nonce) }
  }

  /** Microsoft's answer. Each start works once, in the browser it began in, and for what it was begun for. */
  async validateCallback(data: MicrosoftInput, identities: AuthIdentityProviderService): Promise<AuthenticationResponse> {
    const { state, id_token } = (data.body ?? {}) as Record<string, unknown>
    const no = (why: string) => {
      this.logger_.info(`Microsoft sign-in was refused: ${why}`)
      return { success: false, error: REFUSED }
    }
    if (typeof state !== "string" || !state) {
      return no("no start")
    }
    const started = (await identities.getState(state)) as Started | null
    if (!started?.nonce || started.browser !== fingerprint(this.browserOf(data))) {
      return no("not started in this browser, or too long ago")
    }
    if ((started.connect ?? null) !== (data.connect ?? null)) {
      return no("started for something else")
    }
    let read: Awaited<ReturnType<MicrosoftStatements["read"]>>
    try {
      read = await this.statements_.read(id_token, started.nonce)
    } catch (error) {
      return no(`Microsoft did not answer (${String((error as Error).message).slice(0, 100)})`)
    }
    if ("why" in read) {
      return no(read.why)
    }
    if (data.connect) {
      // Who it is, for the workflow that connects it. Nothing is signed in and nothing is kept here.
      return { success: true, providerData: { account: read.account } }
    }
    try {
      return { success: true, authIdentity: await identities.retrieve({ entity_id: read.account }) }
    } catch (error) {
      if ((error as MedusaError).type === MedusaError.Types.NOT_FOUND) {
        return no("this account is not connected to a shop login")
      }
      throw error
    }
  }
}

export default MicrosoftSignInService
