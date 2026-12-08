import { supabase } from '../../lib/supabase'
import { orderCode, peso, formatPickup } from './orderData'
import { formatKg } from './pricing'
import { EscPos } from '../../lib/escpos'
import { printBytes, stubPrintMethod } from '../../lib/bluetoothPrinter'

// The claim stub: a small slip the customer takes home when the order is made and hands back
// to collect their laundry. It is not an official receipt. Sized for 58 mm thermal printers;
// on wider paper it stays a narrow slip at the top left.

const AUTO_PRINT_KEY = 'laundry-pos:auto-print-stub'

// Whether this device prints a claim stub as soon as a new order is saved. Each device keeps
// its own choice, since only the counter with a printer should print.
export function autoPrintStub() {
  try {
    return localStorage.getItem(AUTO_PRINT_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setAutoPrintStub(on) {
  try {
    if (on) localStorage.removeItem(AUTO_PRINT_KEY)
    else localStorage.setItem(AUTO_PRINT_KEY, 'off')
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
}

const RECEIVED = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  dateStyle: 'medium',
  timeStyle: 'short',
})

function escape(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char])
}

async function loadShop() {
  const full = await supabase.from('shops').select('name,stub_address,stub_phone,stub_note').maybeSingle()
  // Before the claim stub migration is installed only the name exists.
  if (!full.error) return full.data ?? {}
  const basic = await supabase.from('shops').select('name').maybeSingle()
  return basic.data ?? {}
}

async function loadBranchName(branchId) {
  if (!branchId) return null
  const { data } = await supabase.from('branches').select('id,name').eq('active', true)
  // A shop with one branch prints no branch line.
  if (!data || data.length < 2) return null
  return data.find(branch => branch.id === branchId)?.name ?? null
}

function stubItems(order) {
  return [
    ...(order.order_items ?? []).map(item => {
      const qty = Number(item.quantity)
      return {
        name: item.service_name,
        qty: item.pricing === 'per_kg' ? formatKg(qty) : `×${qty}`,
        amount: Math.round(Number(item.price) * qty * 100) / 100,
      }
    }),
    ...(order.order_addons ?? []).map(addon => ({
      name: addon.addon_name ?? addon.addons?.name ?? 'Add-on',
      qty: `×${addon.quantity}`,
      amount: Number(addon.total),
    })),
  ]
}

export function claimStubHtml(order, shop = {}, branchName = null) {
  const code = orderCode(order)
  const total = Number(order.total)
  const regular = Number(order.subtotal ?? order.total)
  const isFree = total === 0
  const paid = Boolean(order.payment_status) || isFree
  const items = stubItems(order)
  const row = (label, value, cls = '') =>
    `<div class="row ${cls}"><span>${escape(label)}</span><span>${escape(value)}</span></div>`

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Claim stub #${escape(code)}</title>
<style>
  @page { margin: 2mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #000; }
  body {
    width: 100%; max-width: 54mm; margin: 0 auto;
    font: 9pt/1.3 ui-monospace, 'SF Mono', Menlo, Consolas, 'Courier New', monospace;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  @media screen { body { padding: 4mm 0; } }
  .center { text-align: center; }
  .shop { font-size: 11pt; font-weight: 700; text-transform: uppercase; word-break: break-word; }
  .small { font-size: 7.5pt; }
  .rule { border-top: 1px dashed #000; margin: 2mm 0; }
  .title { font-size: 10pt; font-weight: 700; letter-spacing: 0.15em; }
  .not-or { font-size: 7.5pt; font-weight: 700; border: 1px solid #000; padding: 0.5mm 1mm; display: inline-block; margin-top: 0.5mm; }
  .label { font-size: 7.5pt; letter-spacing: 0.1em; }
  .code { font-size: 22pt; font-weight: 800; line-height: 1.1; word-break: break-all; }
  .row { display: flex; justify-content: space-between; gap: 2mm; }
  .row span:first-child { min-width: 0; overflow-wrap: anywhere; }
  .row span:last-child { white-space: nowrap; text-align: right; }
  .info span:first-child { flex: none; }
  .info span:last-child { white-space: normal; }
  .strong { font-weight: 700; font-size: 10pt; }
  .note { font-size: 8pt; font-weight: 700; text-align: center; }
  .cut { margin-top: 3mm; font-size: 7pt; text-align: center; letter-spacing: 0.1em; }
</style>
</head>
<body>
  <div class="center">
    <div class="shop">${escape(shop.name || 'Labada')}</div>
    ${branchName ? `<div class="small">${escape(branchName)}</div>` : ''}
    ${shop.stub_address ? `<div class="small">${escape(shop.stub_address)}</div>` : ''}
    ${shop.stub_phone ? `<div class="small">Tel. ${escape(shop.stub_phone)}</div>` : ''}
  </div>
  <div class="rule"></div>
  <div class="center">
    <div class="title">CLAIM STUB</div>
    <div class="not-or">NOT AN OFFICIAL RECEIPT</div>
  </div>
  <div class="rule"></div>
  <div class="center">
    <div class="label">CLAIM NO.</div>
    <div class="code">#${escape(code)}</div>
  </div>
  <div class="rule"></div>
  ${row('Name', order.customer_name, 'info')}
  ${order.customer_phone ? row('Phone', order.customer_phone, 'info') : ''}
  ${order.created_at ? row('Date in', RECEIVED.format(new Date(order.created_at)), 'info') : ''}
  ${order.pickup_at ? row('Pickup', formatPickup(order.pickup_at), 'info') : ''}
  <div class="rule"></div>
  ${items.map(item => row(`${item.name} ${item.qty}`, peso(item.amount))).join('\n  ')}
  <div class="rule"></div>
  ${regular > total ? row('Less discount', `-${peso(regular - total)}`) : ''}
  ${row('TOTAL', isFree ? 'FREE' : peso(total), 'strong')}
  ${row(paid ? 'Status' : 'Balance due', paid ? 'PAID' : peso(total), paid ? '' : 'strong')}
  <div class="rule"></div>
  <div class="note">Present this stub when claiming your laundry. Items are released only upon surrender of this stub.</div>
  ${shop.stub_note ? `<div class="small center" style="margin-top:1.5mm">${escape(shop.stub_note)}</div>` : ''}
  <div class="small center" style="margin-top:1.5mm">This is not an official receipt.</div>
  <div class="cut">- - - cut here - - -</div>
</body>
</html>`
}

// The same stub as ESC/POS commands, for printing straight to a Bluetooth thermal printer.
export function claimStubEscPos(order, shop = {}, branchName = null) {
  const code = orderCode(order)
  const total = Number(order.total)
  const regular = Number(order.subtotal ?? order.total)
  const isFree = total === 0
  const paid = Boolean(order.payment_status) || isFree
  const p = new EscPos()

  p.align('center').bold(true).paragraph(String(shop.name || 'Labada').toUpperCase()).bold(false)
  if (branchName) p.paragraph(branchName)
  if (shop.stub_address) p.paragraph(shop.stub_address)
  if (shop.stub_phone) p.paragraph(`Tel. ${shop.stub_phone}`)
  p.rule()
  p.bold(true).line('CLAIM STUB').bold(false).line('** NOT AN OFFICIAL RECEIPT **')
  p.rule()
  p.line('CLAIM NO.').bold(true).size(2).paragraph(`#${code}`, 2).size(1).bold(false)
  p.rule().align('left')
  p.row('Name', order.customer_name)
  if (order.customer_phone) p.row('Phone', order.customer_phone)
  if (order.created_at) p.row('Date in', RECEIVED.format(new Date(order.created_at)))
  if (order.pickup_at) p.row('Pickup', formatPickup(order.pickup_at))
  p.rule()
  for (const item of stubItems(order)) p.row(`${item.name} ${item.qty}`, peso(item.amount))
  p.rule()
  if (regular > total) p.row('Less discount', `-${peso(regular - total)}`)
  p.bold(true).row('TOTAL', isFree ? 'FREE' : peso(total)).bold(false)
  if (paid) p.row('Status', 'PAID')
  else p.bold(true).row('Balance due', peso(total)).bold(false)
  p.rule().align('center')
  p.paragraph('Present this stub when claiming your laundry. Items are released only upon surrender of this stub.')
  if (shop.stub_note) p.line().paragraph(shop.stub_note)
  p.line().paragraph('This is not an official receipt.')
  p.line('- - - cut here - - -').feed(4)
  return p.toBytes()
}

// Prints the stub the way this device is set up: straight to its Bluetooth printer, or
// through the browser's print dialog. Returns an error message, or '' once sent.
export async function printClaimStub(order) {
  if (stubPrintMethod() === 'bluetooth') {
    const [shop, branchName] = await Promise.all([loadShop(), loadBranchName(order.branch_id)])
    return printBytes(claimStubEscPos(order, shop, branchName))
  }
  return printThroughDialog(order)
}

// Prints the stub through a hidden frame, so no pop-up is needed and it works right after
// an order is saved. Returns an error message, or '' once the print dialog has opened.
async function printThroughDialog(order) {
  const [shop, branchName] = await Promise.all([loadShop(), loadBranchName(order.branch_id)])

  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.append(frame)

  const doc = frame.contentDocument
  if (!doc || !frame.contentWindow) {
    frame.remove()
    return 'The claim stub could not be prepared for printing. Try again.'
  }
  doc.open()
  doc.write(claimStubHtml(order, shop, branchName))
  doc.close()

  const remove = () => setTimeout(() => frame.remove(), 1000)
  frame.contentWindow.addEventListener('afterprint', remove, { once: true })
  // Some browsers never fire afterprint; tidy up after a minute regardless.
  setTimeout(() => frame.isConnected && frame.remove(), 60000)

  try {
    frame.contentWindow.focus()
    frame.contentWindow.print()
    return ''
  } catch {
    frame.remove()
    return 'The browser did not open the print dialog. Try Print claim stub again.'
  }
}
