import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { Card, CardHeader } from '@/components/ui/Card'
import { PageHeader } from '@/components/ui/PageHeader'
import { CargoShipmentList } from '@/features/cargo/components/CargoShipmentList'
import { useCargoAgents, useCargoShipments } from '@/features/cargo/useCargo'
import {
  notifyInfo,
  notifySuccess,
} from '@/features/notifications/useNotifications'
import { formatSupabaseError } from '@/lib/supabase-errors'
import { supabase } from '@/lib/supabase'

export function AdminCargoPage() {
  const agentsQuery = useCargoAgents()
  const {
    shipments,
    isLoading,
    error,
    createShipment,
    advanceStatus,
    assignAgent,
    linkPayment,
  } = useCargoShipments()

  const projectsQuery = useQuery({
    queryKey: ['cargo-project-options'],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from('projects')
        .select('id, title, type, status')
        .neq('status', 'cancelled')
        .order('title', { ascending: true })
      if (queryError) throw queryError
      return data ?? []
    },
  })

  const paymentsQuery = useQuery({
    queryKey: ['cargo-payment-options'],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from('payments')
        .select('id, amount_usd, status, created_at, land_id')
        .in('status', ['pending', 'confirmed'])
        .order('created_at', { ascending: false })
        .limit(80)
      if (queryError) throw queryError

      const landIds = [
        ...new Set(
          (data ?? [])
            .map((row) => row.land_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ]
      const titleByLand = new Map<string, string>()
      if (landIds.length > 0) {
        const { data: lands } = await supabase
          .from('land_records')
          .select('id, title')
          .in('id', landIds)
        for (const land of lands ?? []) {
          titleByLand.set(land.id, land.title)
        }
      }

      return (data ?? []).map((row) => {
        const title = row.land_id
          ? titleByLand.get(row.land_id) ?? 'Deal'
          : 'Payment'
        return {
          id: row.id as string,
          label: `${title} · $${Number(row.amount_usd).toLocaleString()} · ${row.status} · ${String(row.id).slice(0, 8)}`,
        }
      })
    },
  })

  const [showCreate, setShowCreate] = useState(false)
  const [origin, setOrigin] = useState('Shenzhen, China')
  const [destination, setDestination] = useState('Nebraska, USA')
  const [description, setDescription] = useState('')
  const [expectedAt, setExpectedAt] = useState('')
  const [assigneeId, setAssigneeId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [paymentId, setPaymentId] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const onCreate = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setFormError(null)
    try {
      await createShipment({
        origin,
        destination,
        description,
        expectedAt,
        assigneeId: assigneeId || null,
        projectId: projectId || null,
        paymentId: paymentId || null,
      })
      notifySuccess('Shipment created.')
      setDescription('')
      setProjectId('')
      setPaymentId('')
      setShowCreate(false)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not create shipment.'
      setFormError(message)
      notifyInfo(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ui-page">
      <PageHeader
        backTo="/admin/pipeline"
        backLabel="Pipeline"
        eyebrow="CurryOctos"
        title="Cargo & imports"
        description="Track China→USA machine shipments. Link a funding project when this cargo is paid from the portal; assigned agents must approve a stage before you advance."
        actions={
          <Button type="button" onClick={() => setShowCreate((open) => !open)}>
            {showCreate ? 'Close' : 'New shipment'}
          </Button>
        }
      />

      {showCreate ? (
        <Card>
          <CardHeader
            title="New shipment"
            description="Origin, destination, cargo description, expected arrival, and optional project link."
          />
          <form
            className="space-y-5"
            onSubmit={(event) => void onCreate(event)}
          >
            <div className="ui-field-row">
              <div className="ui-field">
                <label htmlFor="cargo-origin" className="ui-label">
                  Origin
                </label>
                <input
                  id="cargo-origin"
                  className="ui-input"
                  value={origin}
                  disabled={busy}
                  onChange={(event) => setOrigin(event.target.value)}
                  required
                />
              </div>
              <div className="ui-field">
                <label htmlFor="cargo-destination" className="ui-label">
                  Destination
                </label>
                <input
                  id="cargo-destination"
                  className="ui-input"
                  value={destination}
                  disabled={busy}
                  onChange={(event) => setDestination(event.target.value)}
                  required
                />
              </div>
            </div>
            <div className="ui-field">
              <label htmlFor="cargo-description" className="ui-label">
                Cargo description
              </label>
              <textarea
                id="cargo-description"
                className="ui-input"
                value={description}
                disabled={busy}
                onChange={(event) => setDescription(event.target.value)}
                required
                placeholder="Machine type, quantity, packing notes…"
              />
            </div>
            <div className="ui-field-row">
              <div className="ui-field">
                <label htmlFor="cargo-expected" className="ui-label">
                  Expected date
                </label>
                <input
                  id="cargo-expected"
                  className="ui-input"
                  type="date"
                  value={expectedAt}
                  disabled={busy}
                  onChange={(event) => setExpectedAt(event.target.value)}
                  required
                />
              </div>
              <div className="ui-field">
                <label htmlFor="cargo-assignee" className="ui-label">
                  Assign agent
                </label>
                <select
                  id="cargo-assignee"
                  className="ui-input"
                  value={assigneeId}
                  disabled={busy || agentsQuery.isLoading}
                  onChange={(event) => setAssigneeId(event.target.value)}
                >
                  <option value="">Unassigned</option>
                  {(agentsQuery.data ?? []).map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.full_name ?? agent.email}
                    </option>
                  ))}
                </select>
                <p className="ui-hint">
                  Optional — assigned agent must approve each stage before
                  advance, and can upload docs.
                </p>
              </div>
            </div>
            <div className="ui-field">
              <label htmlFor="cargo-project" className="ui-label">
                Linked project (optional)
              </label>
              <select
                id="cargo-project"
                className="ui-input"
                value={projectId}
                disabled={busy || projectsQuery.isLoading}
                onChange={(event) => setProjectId(event.target.value)}
              >
                <option value="">No project link</option>
                {(projectsQuery.data ?? [])
                  .slice()
                  .sort((a, b) => {
                    const aCargo = a.type === 'cargo_import' ? 0 : 1
                    const bCargo = b.type === 'cargo_import' ? 0 : 1
                    return aCargo - bCargo
                  })
                  .map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.title}
                      {project.type === 'cargo_import' ? ' · cargo import' : ''}
                    </option>
                  ))}
              </select>
              <p className="ui-hint">
                Prefer a cargo_import project so fundraising and this shipment
                stay tied together.
              </p>
            </div>
            <div className="ui-field">
              <label htmlFor="cargo-payment" className="ui-label">
                Linked seller payout (optional)
              </label>
              <select
                id="cargo-payment"
                className="ui-input"
                value={paymentId}
                disabled={busy || paymentsQuery.isLoading}
                onChange={(event) => setPaymentId(event.target.value)}
              >
                <option value="">No payout link</option>
                {(paymentsQuery.data ?? []).map((payment) => (
                  <option key={payment.id} value={payment.id}>
                    {payment.label}
                  </option>
                ))}
              </select>
              <p className="ui-hint">
                Optional — connect this import to a deal payment. You can also
                link or change it on an existing shipment.
              </p>
            </div>
            {formError ? (
              <p className="ui-alert-danger" role="alert">
                {formError}
              </p>
            ) : null}
            <div className="flex justify-end border-t border-border/80 pt-4">
              <Button type="submit" disabled={busy} size="lg">
                {busy ? 'Creating…' : 'Create shipment'}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted">Loading shipments…</p>
      ) : null}
      {error ? (
        <p className="ui-alert-danger" role="alert">
          {formatSupabaseError(error as Error)}
        </p>
      ) : null}

      {!isLoading && !error ? (
        <CargoShipmentList
          shipments={shipments}
          isAdmin
          agents={agentsQuery.data ?? []}
          payments={paymentsQuery.data ?? []}
          emptyTitle={
            showCreate
              ? 'No cargo shipments yet.'
              : 'No cargo shipments yet — click New shipment to create one.'
          }
          onAdvance={async (shipment) => {
            await advanceStatus(shipment)
            notifySuccess('Status advanced.')
          }}
          onAssign={async (shipmentId, nextAssignee) => {
            await assignAgent(shipmentId, nextAssignee)
            notifySuccess('Assignee updated.')
          }}
          onLinkPayment={async (shipmentId, nextPaymentId) => {
            await linkPayment(shipmentId, nextPaymentId)
            notifySuccess(
              nextPaymentId ? 'Payout linked to shipment.' : 'Payout link cleared.',
            )
          }}
        />
      ) : null}
    </div>
  )
}
