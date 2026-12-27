import { randomBytes } from "node:crypto"
import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { BROWSER_HEADER } from "../modules/microsoft-sign-in/service"

const COOKIE = "__Host-harbour-microsoft"

export function cookieOf(header: string | undefined, name: string) {
  for (const one of (header ?? "").split(";")) {
    const at = one.indexOf("=")
    if (at > 0 && one.slice(0, at).trim() === name) {
      return one.slice(at + 1).trim()
    }
  }
  return ""
}

/**
 * Ties Microsoft's answer to the browser that asked, so nobody can be signed in
 * with somebody else's answer. At the start the browser gets a cookie that a script
 * cannot read; with the answer that cookie comes back. The provider reads it from a
 * header, and what a caller put in that header is always replaced.
 */
export const knowThisBrowser =
  (moment: "start" | "answer") =>
  (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    if (moment === "start") {
      const value = randomBytes(24).toString("base64url")
      req.headers[BROWSER_HEADER] = value
      res.cookie(COOKIE, value, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 10 * 60e3 })
    } else {
      req.headers[BROWSER_HEADER] = cookieOf(req.headers.cookie, COOKIE)
      res.clearCookie(COOKIE, { httpOnly: true, secure: true, sameSite: "strict", path: "/" })
    }
    next()
  }
