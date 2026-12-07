import { useCallback, useEffect, useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'

import OrderRow from '../components/orders/OrderRow'
import OrderCard from '../components/orders/OrderCard'
import OrderDrawer from '../components/orders/OrderDrawer'
import NewOrderForm from '../components/orders/NewOrderForm'
import { ORDER_ROW_GRID, ORDER_SELECT, orderActionError, orderCode, searchPattern } from '../components/orders/orderData'
import Toast from '../components/ui/Toast'
import { button } from '../components/orders/buttons'
import { sendQueuedTexts } from '../lib/sms'
import { WAITING_DAYS, useOrderCounts, waitingCutoff } from '../components/orders/orderCounts'
import { useSearchParams } from 'react-router-dom'
import {
  Search,
  X,
  Plus,
  ClipboardList,
  SearchX,
} from 'lucide-react'

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'done', label: 'Ready' },
  { key: 'released', label: 'Released' },
  { key: 'all', label: 'All' },
]

// Lists opened from a notice rather than a tab.
const VIEWS = {
  waiting: `Ready, dropped off ${WAITING_DAYS}+ days ago. Call or text these customers.`,
}

const PAGE_SIZE = 25

export default function Orders() {
  const { user, role, shop } = useAuth()
  const searchRef = useRef(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const activeTab = searchParams.get('status')
  const filter = TABS.some(tab => tab.key === activeTab) || VIEWS[activeTab] ? activeTab : 'pending'

  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [refresh, setRefresh] = useState(0)

  const [showForm, setShowForm] = useState(false)
  const [editingOrder, setEditingOrder] = useState(null)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [openPayment, setOpenPayment] = useState(false)
  const [saved, setSaved] = useState(null)
  const clearSaved = useCallback(() => setSaved(null), [])
  const paramOpensForm = searchParams.get('action') === 'new'

  const counts = useOrderCounts(refresh)

  function showView(key) {
    setSearchParams({ status: key })
    handleSearch('')
    setActionError('')
  }

  function reloadOrders() {
    setRefresh(value => value + 1)
  }

  // Live updates for this shop only. Without the filter, every order saved in any shop would
  // wake every open screen in every shop to check permissions and reload.
  useEffect(() => {
    if (!user || !shop?.id) return
    let pending
    // Saving one order changes its row several times; reload once per burst.
    const reloadSoon = () => {
      clearTimeout(pending)
      pending = setTimeout(reloadOrders, 400)
    }
    const channel = supabase
      .channel(`orders-${shop.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `shop_id=eq.${shop.id}` }, reloadSoon)
      .subscribe()

    return () => {
      clearTimeout(pending)
      void supabase.removeChannel(channel)
    }
  }, [user, shop?.id])

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    const term = search.trim()
    const start = page * PAGE_SIZE

    async function fetchOrders() {
      setLoading(true)
      setLoadError('')

      const oldestFirst = !term && VIEWS[filter]
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT)
        .order('created_at', { ascending: !!oldestFirst })
        .order('id', { ascending: !!oldestFirst })
        .range(start, start + PAGE_SIZE)
        .abortSignal(controller.signal)

      if (term) query = query.ilike('search_text', searchPattern(term))
      else if (filter === 'waiting') query = query.eq('status', 'done').lt('created_at', waitingCutoff())
      else if (filter !== 'all') query = query.eq('status', filter)

      const { data, error } = await query
      if (controller.signal.aborted) return

      if (error) {
        setLoadError('Orders could not be loaded. Check the connection and retry.')
      } else if (data.length === 0 && page > 0) {
        setPage(value => value - 1)
        return
      } else {
        setOrders(data.slice(0, PAGE_SIZE))
        setHasMore(data.length > PAGE_SIZE)
        setSelectedOrder(current => data.find(order => order.id === current?.id) ?? current)
      }

      setLoading(false)
    }

    const timer = window.setTimeout(fetchOrders, term ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [user, filter, search, page, refresh])

  async function updateStatus(id, status) {
    setActionError('')
    const { error } = await supabase.rpc('advance_order', { p_order_id: id, p_status: status })

    if (error) {
      setActionError(orderActionError(error, 'The status update could not be confirmed. Check the order and retry.'))
    } else {
      setSelectedOrder(order => order?.id === id ? { ...order, status } : order)
      // Marking ready queues the customer's text in the database; ask for it to be sent now.
      if (status === 'done') void sendQueuedTexts()
    }

    reloadOrders()
  }

  async function markPaid(id, request) {
    const { error, status } = await supabase.rpc('record_order_payment', {
      p_order_id: id,
      p_request_id: request.id,
      p_method: request.method,
      p_expected_total: request.amount,
    })

    if (error) {
      return { error, status }
    }

    setSelectedOrder(order => order?.id === id ? { ...order, payment_status: true } : order)
    reloadOrders()
    return {}
  }

  async function voidOrder(id, reason) {
    const { error } = await supabase.rpc('void_order', { p_order_id: id, p_reason: reason })

    if (error) {
      return orderActionError(error, 'The void could not be confirmed. Refresh the order before retrying.')
    }

    setSelectedOrder(null)
    reloadOrders()
    return ''
  }

  function handleSearch(value) {
    setSearch(value)
    setPage(0)
  }

  function openOrder(order, showPayment = false) {
    setActionError('')
    setOpenPayment(showPayment)
    setSelectedOrder(order)
  }

  // A link from a customer's page (?order=…) opens that order's details.
  const linkedOrderId = searchParams.get('order')
  useEffect(() => {
    if (!linkedOrderId) return
    let active = true
    supabase.from('orders').select(ORDER_SELECT).eq('id', linkedOrderId).maybeSingle().then(({ data }) => {
      if (!active) return
      if (data) openOrder(data)
      setSearchParams(params => {
        const next = new URLSearchParams(params)
        next.delete('order')
        return next
      }, { replace: true })
    })
    return () => { active = false }
  }, [linkedOrderId, setSearchParams])

  function handleNewOrder() {
    setSelectedOrder(null)
    setEditingOrder(null)
    setShowForm(true)
  }

  function handleEditOrder(order) {
    setSelectedOrder(null)
    setEditingOrder(order)
  }

  function closeForm() {
    setShowForm(false)
    setEditingOrder(null)
    if (paramOpensForm) {
      const params = new URLSearchParams(searchParams)
      params.delete('action')
      params.delete('customer')
      setSearchParams(params, { replace: true })
    }
  }

  async function handleFormCreated(orderId) {
    const wasEditing = Boolean(editingOrder)
    closeForm()
    setActionError('')
    reloadOrders()

    const { data, error } = await supabase.from('orders').select(ORDER_SELECT).eq('id', orderId).single()
    if (error) {
      setActionError('The order was saved, but its details could not be loaded. Use the order list to reopen it.')
    } else {
      setSaved({ message: wasEditing ? 'Changes saved' : 'Order saved', detail: `#${orderCode(data)}` })
      openOrder(data)
    }
  }

  return (
    <div className="flex h-[calc(100dvh-6rem-env(safe-area-inset-bottom))] bg-puti md:h-dvh">

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <h1 className="sr-only">Orders</h1>

        {/* SEARCH + NEW ORDER */}
        <div className="bg-surface px-4 pt-3 pb-2 flex items-center gap-3 md:px-6 md:pt-4">

          <div className="flex-1 relative">

            <Search
              size={17}
              className="
                absolute left-3.5 top-1/2 -translate-y-1/2
                text-muted
                pointer-events-none
              "
            />

            <input
              ref={searchRef}
              type="search"
              placeholder="Search name, claim #, or phone"
              aria-label="Search orders across all statuses"
              maxLength={120}
              value={search}
              onChange={e => handleSearch(e.target.value)}
              className="
                w-full h-12
                pl-10 pr-10
                rounded-control
                border border-line
                bg-puti
                text-sm text-uling
                placeholder:text-muted
                focus:outline-none
                focus:bg-surface
                focus:border-tina-ink
                [&::-webkit-search-cancel-button]:hidden
                transition-colors
              "
            />

            {search && (
              <button
                type="button"
                onClick={() => {
                  handleSearch('')
                  searchRef.current?.focus()
                }}
                aria-label="Clear search"
                className="
                  absolute right-2.5 top-1/2 -translate-y-1/2
                  w-7 h-7
                  flex items-center justify-center
                  rounded-full
                  text-muted
                  hover:bg-line
                  hover:text-uling
                  transition-colors
                "
              >
                <X size={15} />
              </button>
            )}

          </div>

          <button
            type="button"
            onClick={handleNewOrder}
            className="
              hidden md:inline-flex
              items-center gap-1.5
              shrink-0
              h-12 px-4
              rounded-control
              text-sm font-semibold
              bg-tina text-white
              hover:bg-tina-700
              active:bg-tina-800
              transition-colors
            "
          >
            <Plus size={17} aria-hidden="true" />
            New order
          </button>

        </div>

        {/* FILTER TABS */}
        <div className="
          bg-surface
          border-b border-line
          px-2 md:px-4
          flex
          overflow-x-auto
        " role="group" aria-label="Filter orders by status">
          {TABS.map(tab => {
            const isActive = !search.trim() && filter === tab.key

            return (
              <button
                type="button"
                key={tab.key}
                onClick={() => showView(tab.key)}
                aria-pressed={isActive}
                className={`
                  relative shrink-0
                  h-12 px-1.5 sm:px-3
                  text-sm
                  transition-colors
                  after:absolute after:inset-x-1.5 sm:after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-full

                  ${
                    isActive
                      ? 'font-semibold text-uling after:bg-uling'
                      : 'font-medium text-muted hover:text-uling after:bg-transparent'
                  }
                `}
              >
                {tab.label}
                {counts?.[tab.key] > 0 && (
                  <span className="num ml-1 rounded-full bg-puti px-1 py-0.5 sm:px-1.5 text-xs font-semibold text-uling">
                    {counts[tab.key]}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {search.trim() ? (
          <p className="px-4 py-2 text-xs text-muted md:px-6">Searching every status</p>
        ) : filter !== 'waiting' && counts?.waiting > 0 ? (
          <p className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning-bg px-3.5 py-2.5 text-sm text-warning md:mx-6" role="status">
            <span>
              <strong className="font-semibold">{counts.waiting} {counts.waiting === 1 ? 'order' : 'orders'}</strong> not picked up for {WAITING_DAYS}+ days
            </span>
            <button type="button" onClick={() => showView('waiting')} className="min-h-9 shrink-0 font-semibold underline decoration-warning underline-offset-4">
              View
            </button>
          </p>
        ) : VIEWS[filter] && (
          <p className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-uling md:px-6" role="status">
            <span>{VIEWS[filter]}</span>
            <button type="button" onClick={() => showView('pending')} className="shrink-0 font-semibold text-uling underline decoration-line underline-offset-4">
              Show pending
            </button>
          </p>
        )}

        {actionError && !selectedOrder && (
          <p role="alert" className="mx-4 my-2 rounded-lg bg-danger-bg px-4 py-3 text-sm text-danger md:mx-6">{actionError}</p>
        )}

        {/* ORDER LIST */}
        <div className="min-h-0 flex-1 overflow-y-auto">

          {loadError ? (
            <div role="alert" className="mx-4 mt-4 rounded-lg bg-danger-bg px-4 py-3 text-sm text-danger">
              {loadError}{' '}
              <button type="button" className="font-semibold underline" onClick={reloadOrders}>Retry</button>
            </div>
          ) : loading ? (
            <>
              {/* Desktop skeleton */}
              <div className="
                hidden xl:block
                bg-surface
                rounded-xl
                border border-line
                mx-6 my-5
                overflow-hidden
              ">
                {Array.from({ length: 6 }).map((_, i) => (
                  <SkeletonRow key={i} />
                ))}
              </div>

              {/* Mobile skeleton */}
              <div className="xl:hidden grid gap-3 px-3 pt-3 pb-4 md:grid-cols-2 md:px-6 md:pt-5">
                {Array.from({ length: 5 }).map((_, i) => (
                  <SkeletonCard key={i} />
                ))}
              </div>
            </>
          ) : orders.length === 0 ? (

            search.trim() ? (
              <NoResults
                query={search}
                onClear={() => handleSearch('')}
              />
            ) : (
              <EmptyState
                filter={filter}
                onNewOrder={handleNewOrder}
              />
            )

          ) : (
            <>
              {/* DESKTOP TABLE */}
              <div className="
                hidden xl:block
                bg-surface
                rounded-xl
                border border-line
                mx-6 my-5
                overflow-hidden
              ">

                <div className={`
                  grid ${ORDER_ROW_GRID}
                  gap-x-4
                  text-xs
                  font-medium
                  text-muted
                  px-5 py-2.5
                  bg-puti
                `}>
                  <span>Claim and customer</span>
                  <span>Services</span>
                  <span>Total</span>
                  <span>Status</span>
                  <span className="sr-only">Actions</span>
                </div>

                {orders.map(order => (
                  <OrderRow
                    key={order.id}
                    order={order}
                    onClick={() => openOrder(order)}
                    onUpdateStatus={updateStatus}
                    onOpenPayment={() => openOrder(order, true)}
                    isActive={selectedOrder?.id === order.id}
                  />
                ))}

              </div>

              {/* MOBILE CARDS */}
              <div className="
                xl:hidden
                grid
                gap-3
                px-3
                pt-3
                pb-4
                md:grid-cols-2
                md:px-6
                md:pt-5
              ">
                {orders.map(order => (
                  <OrderCard
                    key={order.id}
                    order={order}
                    onClick={() => openOrder(order)}
                    onUpdateStatus={updateStatus}
                    onOpenPayment={() => openOrder(order, true)}
                    isActive={selectedOrder?.id === order.id}
                  />
                ))}
              </div>
            </>
          )}

        </div>

        {!loading && !loadError && (page > 0 || hasMore) && (
          <nav aria-label="Order pages" className="flex items-center justify-center gap-4 border-t border-tina-200 bg-surface px-4 py-3 text-sm">
            <button type="button" disabled={page === 0} onClick={() => setPage(value => value - 1)} className="rounded border px-3 py-2 disabled:opacity-40">Previous</button>
            <span>Page {page + 1}</span>
            <button type="button" disabled={!hasMore} onClick={() => setPage(value => value + 1)} className="rounded border px-3 py-2 disabled:opacity-40">Next</button>
          </nav>
        )}

        {/* NEW / EDIT ORDER FORM */}
        {(showForm || paramOpensForm || editingOrder) && (
          <NewOrderForm
            key={editingOrder?.id ?? 'new'}
            order={editingOrder}
            customerId={editingOrder ? null : searchParams.get('customer')}
            onClose={closeForm}
            onCreated={handleFormCreated}
          />
        )}

        {/* ORDER DRAWER */}
        {selectedOrder && (
          <OrderDrawer
            key={selectedOrder.id}
            order={selectedOrder}
            actionError={actionError}
            startPayment={openPayment}
            onClose={() => setSelectedOrder(null)}
            onUpdateStatus={updateStatus}
            onMarkPaid={markPaid}
            onEdit={handleEditOrder}
            onVoid={role === 'manager' ? voidOrder : undefined}
          />
        )}

        <Toast message={saved?.message} detail={saved?.detail} onDone={clearSaved} />
      </main>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="rounded-xl border border-line bg-surface p-4 animate-pulse space-y-3" aria-hidden="true">
      <div className="flex items-center justify-between">
        <div className="h-6 w-16 rounded-md bg-tag/40" />
        <div className="h-5 w-16 rounded-full bg-puti" />
      </div>
      <div className="h-4 w-36 rounded bg-line" />
      <div className="h-3 w-44 rounded bg-puti" />
      <div className="h-6 w-28 rounded bg-line" />
      <div className="h-12 w-full rounded-control bg-puti" />
    </div>
  )
}

function SkeletonRow() {
  return (
    <div className={`grid ${ORDER_ROW_GRID} items-center gap-x-4 border-t border-line px-5 py-4 animate-pulse`} aria-hidden="true">
      <div className="flex items-center gap-3">
        <div className="h-6 w-14 rounded-md bg-tag/40" />
        <div className="h-3.5 w-28 rounded bg-line" />
      </div>
      <div className="h-3 w-32 rounded bg-puti" />
      <div className="h-4 w-20 rounded bg-line" />
      <div className="h-5 w-16 rounded-full bg-puti" />
      <div className="ml-auto h-10 w-28 rounded-control bg-puti" />
    </div>
  )
}

function NoResults({ query, onClear }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 py-24 text-center">
      <SearchX size={28} className="mb-3 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-uling">
        Nothing matches “{query}”
      </p>
      <p className="mt-1 mb-5 text-sm text-muted">
        Check the claim number on the customer’s tag, or search their name or phone.
      </p>
      <button type="button" onClick={onClear} className={button('secondary')}>
        Clear search
      </button>
    </div>
  )
}

const EMPTY_COPY = {
  pending: ['No laundry in progress', 'New orders show up here until they are ready.'],
  done: ['Nothing waiting for pickup', 'Orders you mark ready show up here.'],
  released: ['No released orders yet', 'Orders show up here after the customer picks them up.'],
  all: ['No orders yet', 'Create the first order to get started.'],
  waiting: ['No old laundry on the shelf', `Ready orders show up here when they are not picked up after ${WAITING_DAYS} days.`],
}

function EmptyState({ filter, onNewOrder }) {
  const [title, hint] = EMPTY_COPY[filter] ?? EMPTY_COPY.all
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 py-24 text-center">
      <ClipboardList size={28} className="mb-3 text-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-uling">{title}</p>
      <p className="mt-1 mb-5 text-sm text-muted">{hint}</p>
      {(filter === 'pending' || filter === 'all') && (
        <button type="button" onClick={onNewOrder} className={button('primary')}>
          <Plus size={17} aria-hidden="true" />
          New order
        </button>
      )}
    </div>
  )
}