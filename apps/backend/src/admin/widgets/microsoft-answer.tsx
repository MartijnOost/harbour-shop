import { useEffect, useRef, useState } from "react"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { InlineTip, Text } from "@medusajs/ui"
import { useNavigate } from "react-router-dom"
import { call, connecting, said } from "../lib/microsoft"

const NOT_LET_IN =
  "The shop did not let this Microsoft account in. Is it connected? If not, sign in with your password, open your profile and choose \"Connect Microsoft\". If it is, try again."

/**
 * Microsoft sends the browser back to the sign-in page, with its answer behind the #.
 * This hands that answer to the shop: to sign in, or to connect the account to the
 * login that is used now. The button itself is Medusa's own, "Continue with Microsoft".
 */
const MicrosoftAnswer = () => {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const handled = useRef(false)

  useEffect(() => {
    const answer = new URLSearchParams(window.location.hash.slice(1))
    if (handled.current || !answer.has("state")) {
      return
    }
    handled.current = true
    // The answer works once; it does not stay in the address or the history.
    window.history.replaceState(window.history.state, "", window.location.pathname)
    const forConnecting = connecting.end(answer.get("state"))

    const run = async () => {
      if (answer.has("error")) {
        throw new Error("You are not signed in: Microsoft was cancelled or said no. You can try again.")
      }
      const body = { state: answer.get("state"), id_token: answer.get("id_token") }
      if (forConnecting) {
        await call("POST", "/admin/harbour/microsoft", body)
        said.keep({ ok: true, text: "Your Microsoft account is connected. Next time you can choose \"Continue with Microsoft\"." })
        return navigate("/settings/profile", { replace: true })
      }
      const { token, mfa_required } = await call<{ token?: string; mfa_required?: boolean }>(
        "POST", "/auth/user/microsoft/callback", body
      ).catch(() => {
        throw new Error(NOT_LET_IN)
      })
      if (mfa_required || !token) {
        throw new Error("Your shop login asks for an extra code. Sign in with your password to give it.")
      }
      await call("POST", "/auth/session", {}, { authorization: `Bearer ${token}` })
      navigate("/", { replace: true })
    }

    setBusy(true)
    run().catch((error: Error) => {
      if (forConnecting) {
        said.keep({ ok: false, text: error.message })
        return navigate("/settings/profile", { replace: true })
      }
      setProblem(error.message)
      setBusy(false)
    })
  }, [navigate])

  if (busy) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-ui-bg-subtle" role="status">
        <Text>Checking Microsoft&apos;s answer…</Text>
      </div>
    )
  }
  return problem ? (
    <div role="alert">
      <InlineTip label="Not signed in" variant="error">{problem}</InlineTip>
    </div>
  ) : null
}

export const config = defineWidgetConfig({ zone: "login.before" })

export default MicrosoftAnswer
