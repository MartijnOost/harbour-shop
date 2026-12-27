import { useEffect, useState } from "react"
import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, InlineTip, StatusBadge, Text } from "@medusajs/ui"
import { type Said, call, connecting, said } from "../lib/microsoft"

type State = { on: boolean; connected: boolean }
const PATH = "/admin/harbour/microsoft"

/** On the profile: connects a Microsoft account to this shop login, or takes it off again. */
const MicrosoftProfile = () => {
  const [state, setState] = useState<State | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<Said | null>(null)

  useEffect(() => {
    setMessage(said.take())
    // A team's login may not connect an account: the shop refuses, and this part stays away.
    call<State>("GET", PATH).then(setState).catch(() => setState(null))
  }, [])

  if (!state?.on) {
    return null
  }

  const press = async () => {
    setBusy(true)
    setMessage(null)
    try {
      if (state.connected) {
        setState(await call<State>("DELETE", PATH))
        setMessage({ ok: true, text: "Your Microsoft account is disconnected. You sign in with your password." })
        setBusy(false)
        return
      }
      const { location } = await call<{ location: string }>("POST", `${PATH}/start`, {})
      connecting.begin(location)
      window.location.href = location
    } catch (error) {
      setMessage({ ok: false, text: (error as Error).message })
      setBusy(false)
    }
  }
  const label = state.connected ? "Disconnect Microsoft" : "Connect Microsoft"
  const doing = state.connected ? "Disconnecting…" : "Going to Microsoft…"

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <div>
          <Heading level="h2">Sign in with Microsoft</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Connect your Microsoft work account to this shop login. A password you have keeps working.
          </Text>
        </div>
        <div className="flex items-center gap-x-3">
          <StatusBadge color={state.connected ? "green" : "grey"}>
            {state.connected ? "Connected" : "Not connected"}
          </StatusBadge>
          <Button size="small" variant="secondary" disabled={busy} onClick={press}>
            {busy ? doing : label}
          </Button>
        </div>
      </div>
      {message && (
        <div className="px-6 py-4" role={message.ok ? "status" : "alert"}>
          <InlineTip label={message.ok ? "Done" : "Not done"} variant={message.ok ? "success" : "error"}>
            {message.text}
          </InlineTip>
        </div>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "profile.details.after" })

export default MicrosoftProfile
