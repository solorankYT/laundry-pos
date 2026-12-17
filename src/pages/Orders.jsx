import { useCallback, useEffect, useState, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'

import OrderRow from '../components/orders/OrderRow'
import OrderCard from '../components/orders/OrderCard'
import OrderDrawer from '../components/orders/OrderDrawer'
import { autoPrintStub, printClaimStub } from '../components/orders/claimStub'
import NewOrderForm from '../components/orders/NewOrderForm'
import { ORDER_ROW_GRID, ORDER_SELECT, orderActionError, orderCode, searchPattern } from '../components/orders/orderData'
import Toast from '../components/ui/Toast'
import { BUTTON, button } from '../components/orders/buttons'
import Notice from '../components/ui/Notice'
import Skeleton from '../components/ui/Skeleton'
import EmptyState from '../components/ui/EmptyState'
import { sendQueuedTexts } from '../lib/sms'
import { WAITING_DAYS, useOrderCounts, waitingCutoff } from '../components/orders/orderCounts'
import OrderFilters from '../components/orders/OrderFilters'
import { applyOrderFilters, readOrderFilters } from '../components/orders/orderFilterOptions'
import { useSearchParams } from 'react-router-dom'
import {
  Search,
  X,
  Plus,
  PackageOpen,
  LoaderCircle,
} from 'lucide-react'

const TABS = [
  { key: 'pending', label: 'Pending' },
  { key: 'done', label: 'Ready' },
  { key: 'released', label: 'Picked up' },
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
  const [total, setTotal] = useState(null)
  // Which filters the shown orders belong to; a mismatch means a fresh list is loading.
  const [loadedKey, setLoadedKey] = useState(null)
  const [fetching, setFetching] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [refresh, setRefresh] = useState(0)

  const filters = readOrderFilters(searchParams)
  const { payment, date, sort } = filters
  const listKey = `${filter}|${search.trim()}|${payment}|${date}|${sort}`
  const loading = loadedKey !== listKey
  const loadingMore = !loading && fetching && orders.length < limit
  const hasMore = total != null && orders.length < total

  const [showForm, setShowForm] = useState(false)
  const [editingOrder, setEditingOrder] = useState(null)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [openPayment, setOpenPayment] = useState(false)
  const [saved, setSaved] = useState(null)
  const clearSaved = useCallback(() => setSaved(null), [])
  const paramOpensForm = searchParams.get('action') === 'new'
  // Starting a new order from a link (?action=new, from a customer's page or the menu): take the
  // link off the address first, so the phone's Back button then closes the form cleanly.
  const [formCustomer, setFormCustomer] = useState(null)
  if (paramOpensForm && !showForm) {
    setSelectedOrder(null)
    setEditingOrder(null)
    setFormCustomer(searchParams.get('customer'))
    setShowForm(true)
  }
  useEffect(() => {
    if (!paramOpensForm) return
    setSearchParams(params => {
      const next = new URLSearchParams(params)
      next.delete('action')
      next.delete('customer')
      return next
    }, { replace: true })
  }, [paramOpensForm, setSearchParams])

  const counts = useOrderCounts(refresh)

  // Change some address-bar params (status, pay, date, sort) and keep the rest.
  function updateParams(changes) {
    setSearchParams(params => {
      const next = new URLSearchParams(params)
      for (const [name, value] of Object.entries(changes)) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      return next
    }, { replace: true })
    setLimit(PAGE_SIZE)
  }

  function showView(key) {
    updateParams({ status: key })
    handleSearch('')
    setActionError('')
  }

  function clearFilters() {
    updateParams({ pay: '', date: '', sort: '' })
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

    async function fetchOrders() {
      setFetching(true)
      setLoadError('')

      // The "not picked up" list starts with whoever has waited longest.
      const oldestFirst = sort === 'oldest' || (!sort && !term && Boolean(VIEWS[filter]))
      // Reloads (live updates, Load more) fetch every row shown so far, so the list keeps its place.
      let query = supabase
        .from('orders')
        .select(ORDER_SELECT, { count: 'exact' })
        .order('created_at', { ascending: oldestFirst })
        .order('id', { ascending: oldestFirst })
        .range(0, limit - 1)
        .abortSignal(controller.signal)

      if (term) query = query.ilike('search_text', searchPattern(term))
      else if (filter === 'waiting') query = query.eq('status', 'done').lt('created_at', waitingCutoff())
      else if (filter !== 'all') query = query.eq('status', filter)
      query = applyOrderFilters(query, { payment, date })

      const { data, count, error } = await query
      if (controller.signal.aborted) return

      if (error) {
        setLoadError('Orders could not be loaded. Check the connection and retry.')
      } else {
        setOrders(data)
        setTotal(count ?? data.length)
        setLoadedKey(listKey)
        setSelectedOrder(current => data.find(order => order.id === current?.id) ?? current)
      }

      setFetching(false)
    }

    const timer = window.setTimeout(fetchOrders, term ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [user, filter, search, payment, date, sort, limit, refresh, listKey])

  // Texts wait a few seconds after "Ready", so a wrong tap can be undone before the customer
  // is told. If the app closes first, the text goes out the next time Orders opens.
  const textTimer = useRef(null)
  useEffect(() => () => clearTimeout(textTimer.current), [])

  async function updateStatus(id, status, { undo = false } = {}) {
    setActionError('')
    const before = orders.find(order => order.id === id) ?? (selectedOrder?.id === id ? selectedOrder : null)
    const { error } = await supabase.rpc('advance_order', { p_order_id: id, p_status: status })

    if (error) {
      setActionError(orderActionError(error, 'The status could not be saved. Check the connection and try again.'))
    } else {
      setSelectedOrder(order => order?.id === id ? { ...order, status, updated_at: new Date().toISOString() } : order)
      const code = before ? `#${orderCode(before)}` : ''
      if (status === 'done' && !undo) {
        clearTimeout(textTimer.current)
        textTimer.current = setTimeout(() => void sendQueuedTexts(), 9000)
      }
      if (undo) {
        setSaved({ message: status === 'pending' ? 'Back to not ready' : 'Back to ready', detail: code })
      } else if (status === 'done' || status === 'released') {
        const previous = status === 'done' ? 'pending' : 'done'
        setSaved({
          message: status === 'done' ? 'Marked ready' : 'Given to customer',
          detail: code,
          action: {
            label: 'Undo',
            onClick: () => {
              if (status === 'done') clearTimeout(textTimer.current)
              void updateStatus(id, previous, { undo: true })
            },
          },
        })
      } else if (status === 'pending') {
        setSaved({ message: 'Back to not ready', detail: code })
      }
    }

    reloadOrders()
  }

  // Texts still waiting (for example after a lost connection) go out when Orders opens or the
  // app comes back to the screen.
  useEffect(() => {
    if (!user) return
    void sendQueuedTexts()
    const onVisible = () => { if (document.visibilityState === 'visible') void sendQueuedTexts() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [user])

  async function markPaid(id, request) {
    const { error, status } = await supabase.rpc('record_order_payment', {
      p_order_id: id,
      p_request_id: request.id,
      p_method: request.method,
      p_expected_total: request.amount,
      ...(request.paidOn ? { p_paid_on: request.paidOn } : {}),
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

  async function undoPayment(id, reason) {
    const { error } = await supabase.rpc('undo_order_payment', { p_order_id: id, p_reason: reason })

    if (error) {
      return orderActionError(error, 'The undo could not be confirmed. Close and reopen the order to check it.')
    }

    setSelectedOrder(order => order?.id === id ? { ...order, payment_status: false } : order)
    setSaved({ message: 'Payment undone', detail: 'The order is not paid now.' })
    reloadOrders()
    return ''
  }

  async function deleteOrder(id, reason) {
    const { error } = await supabase.rpc('delete_order', { p_order_id: id, p_reason: reason })

    if (error) {
      return orderActionError(error, 'The delete could not be confirmed. Refresh the orders before retrying.')
    }

    if (selectedOrder?.id === id) setSaved({ message: 'Order deleted', detail: `#${orderCode(selectedOrder)}` })
    setSelectedOrder(null)
    reloadOrders()
    return ''
  }

  function handleSearch(value) {
    setSearch(value)
    setLimit(PAGE_SIZE)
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
    setFormCustomer(null)
    setShowForm(true)
  }

  function handleEditOrder(order) {
    setSelectedOrder(null)
    setEditingOrder(order)
  }

  function closeForm() {
    setShowForm(false)
    setEditingOrder(null)
    setFormCustomer(null)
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
      setSaved({ message: wasEditing ? 'Changes saved' : 'Order saved', detail: `#${orderCode(data)}`, fill: !wasEditing })
      openOrder(data)
      // The claim stub goes to the customer when the order is made, not when it is ready.
      if (!wasEditing && autoPrintStub()) {
        const printError = await printClaimStub(data)
        if (printError) setActionError(printError)
      }
    }
  }

  return (
    // Phones: the whole page scrolls, with search and the status tabs pinned on top, so the
    // list gets the full screen. Tablets and up: the header stays put and the list scrolls.
    <div className="flex bg-puti md:h-dvh">

      <main className="relative flex min-w-0 flex-1 flex-col md:overflow-hidden">
        <h1 className="sr-only">Orders</h1>

        <div className="sticky top-0 z-20 shadow-[0_1px_0_var(--color-line)] md:static md:shadow-none">
        {/* SEARCH + NEW ORDER */}
        <div className="bg-surface px-3 pt-2.5 pb-1.5 flex items-center gap-3 md:px-6 md:pt-4 md:pb-2">

          <div className="flex-1 relative">

            <Search
              size={20}
              className="
                absolute left-3.5 top-1/2 -translate-y-1/2
                text-muted
                pointer-events-none
              "
            />

            <input
              ref={searchRef}
              type="search"
              placeholder="Name, claim #, or phone"
              aria-label="Search orders across all statuses"
              maxLength={120}
              value={search}
              onChange={e => handleSearch(e.target.value)}
              className="
                w-full h-12
                pl-10 pr-10
                rounded-control
                border border-line
                bg-surface
                text-base text-uling
                placeholder:text-muted
                focus:outline-none
                focus:border-tina-ink
                focus:ring-1 focus:ring-tina-ink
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
                  w-12 h-12
                  flex items-center justify-center
                  rounded-control
                  text-muted
                  hover:bg-line
                  hover:text-uling
                  transition-colors
                "
              >
                <X size={20} aria-hidden="true" />
              </button>
            )}

          </div>

          <button
            type="button"
            onClick={handleNewOrder}
            className={`max-md:hidden shrink-0 ${button('primary')} ${BUTTON.counter}`}
          >
            <Plus size={20} aria-hidden="true" />
            New order
          </button>

        </div>

        {/* FILTER TABS */}
        <div className="
          bg-surface
          md:border-b md:border-line
          px-1.5 md:px-4
          flex
          overflow-x-auto
          [scrollbar-width:none]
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
                  h-12 px-2.5 sm:px-3
                  text-sm
                  transition-colors
                  after:absolute after:inset-x-2.5 sm:after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t-full

                  ${
                    isActive
                      ? 'font-semibold text-tina-ink after:bg-tina-ink'
                      : 'font-medium text-muted hover:text-uling after:bg-transparent'
                  }
                `}
              >
                {tab.label}
                {counts?.[tab.key] > 0 && (
                  <span className="num ml-1.5 rounded-full bg-puti px-1.5 py-0.5 text-xs font-semibold text-uling ring-1 ring-inset ring-line">
                    {counts[tab.key]}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        </div>

        <OrderFilters
          filters={filters}
          unpaidCount={counts?.unpaid}
          onChange={updateParams}
          onClear={clearFilters}
        />

        {search.trim() ? (
          <p className="px-4 py-2 text-xs text-muted md:px-6">Searching every status</p>
        ) : filter !== 'waiting' && counts?.waiting > 0 ? (
          <p className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-control bg-warning-bg py-1 pl-3.5 pr-2 text-sm text-warning md:mx-6" role="status">
            <span className="flex items-center gap-2">
              <PackageOpen size={20} aria-hidden="true" className="shrink-0" />
              <span>
              <strong className="font-semibold">{counts.waiting} {counts.waiting === 1 ? 'order' : 'orders'}</strong> not picked up for {WAITING_DAYS}+ days
              </span>
            </span>
            <button type="button" onClick={() => showView('waiting')} className="min-h-12 shrink-0 px-2 font-semibold underline decoration-warning underline-offset-4">
              View
            </button>
          </p>
        ) : VIEWS[filter] && (
          <p className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-uling md:px-6" role="status">
            <span>{VIEWS[filter]}</span>
            <button type="button" onClick={() => showView('pending')} className="min-h-12 shrink-0 font-semibold text-tina-ink underline decoration-tina-200 underline-offset-4">
              Show pending
            </button>
          </p>
        )}

        {actionError && !selectedOrder && (
          <Notice className="mx-4 my-2 md:mx-6">{actionError}</Notice>
        )}

        {/* ORDER LIST */}
        <div className="md:min-h-0 md:flex-1 md:overflow-y-auto">

          {loadError ? (
            <Notice className="mx-4 mt-4 md:mx-6">
              {loadError}{' '}
              <button type="button" className="min-h-12 font-semibold underline underline-offset-4" onClick={reloadOrders}>Try again</button>
            </Notice>
          ) : loading ? (
            <div role="status" aria-label="Loading orders">
              {/* Desktop skeleton */}
              <div className="
                hidden xl:block
                bg-surface
                rounded-card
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
            </div>
          ) : orders.length === 0 ? (

            search.trim() ? (
              <NoResults
                query={search}
                onClear={() => handleSearch('')}
              />
            ) : payment || date ? (
              <EmptyState
                className="py-24"
                message="No orders match these filters."
                action={<button type="button" onClick={clearFilters} className={button('secondary')}>Clear filters</button>}
              />
            ) : (
              <NoOrders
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
                rounded-card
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

              <div className="flex flex-col items-center gap-3 px-4 pt-1 pb-8 xl:-mt-1">
                <p className="text-sm text-muted" aria-live="polite">
                  Showing <span className="num font-semibold text-uling">{orders.length.toLocaleString()}</span> of{' '}
                  <span className="num font-semibold text-uling">{(total ?? orders.length).toLocaleString()}</span>{' '}
                  {total === 1 ? 'order' : 'orders'}
                </p>
                {hasMore && (
                  <button
                    type="button"
                    onClick={() => setLimit(value => value + PAGE_SIZE)}
                    disabled={loadingMore}
                    className={`w-full max-w-xs ${button('secondary')}`}
                  >
                    {loadingMore && <LoaderCircle size={18} aria-hidden="true" className="animate-spin" />}
                    {loadingMore ? 'Loading…' : `Load ${Math.min(PAGE_SIZE, total - orders.length)} more`}
                  </button>
                )}
              </div>
            </>
          )}

        </div>

        {/* NEW / EDIT ORDER FORM */}
        {(showForm || editingOrder) && !paramOpensForm && (
          <NewOrderForm
            key={editingOrder?.id ?? 'new'}
            order={editingOrder}
            customerId={editingOrder ? null : formCustomer}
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
            onDelete={role === 'manager' ? deleteOrder : undefined}
            onUndoPayment={undoPayment}
          />
        )}

        <Toast message={saved?.message} detail={saved?.detail} fill={saved?.fill} action={saved?.action} onDone={clearSaved} />
      </main>
    </div>
  )
}

function SkeletonCard() {
  return (
    <div className="space-y-3 rounded-card border border-line bg-surface p-4" aria-hidden="true">
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-16" />
        <Skeleton className="h-6 w-20 rounded-full" />
      </div>
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-8 w-32" />
      <Skeleton className="h-12 w-full" />
    </div>
  )
}

function SkeletonRow() {
  return (
    <div className={`grid ${ORDER_ROW_GRID} items-center gap-x-4 border-t border-line px-5 py-4`} aria-hidden="true">
      <div className="flex items-center gap-3">
        <Skeleton className="h-7 w-14" />
        <Skeleton className="h-4 w-28" />
      </div>
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-5 w-20" />
      <Skeleton className="h-6 w-20 rounded-full" />
      <Skeleton className="ml-auto h-12 w-28" />
    </div>
  )
}

function NoResults({ query, onClear }) {
  return (
    <EmptyState
      className="py-24"
      message={`Nothing matches “${query}”. Check the claim number, name or phone.`}
      action={<button type="button" onClick={onClear} className={button('secondary')}>Clear search</button>}
    />
  )
}

const EMPTY_COPY = {
  pending: 'No laundry in progress.',
  done: 'Nothing waiting for pickup.',
  released: 'No released orders yet.',
  all: 'No orders yet.',
  waiting: `No laundry left on the shelf for ${WAITING_DAYS}+ days.`,
}

function NoOrders({ filter, onNewOrder }) {
  return (
    <EmptyState
      className="py-24"
      message={EMPTY_COPY[filter] ?? EMPTY_COPY.all}
      action={(filter === 'pending' || filter === 'all') && (
        <button type="button" onClick={onNewOrder} className={`${button('primary')} ${BUTTON.counter}`}>
          <Plus size={20} aria-hidden="true" />
          New order
        </button>
      )}
    />
  )
}
