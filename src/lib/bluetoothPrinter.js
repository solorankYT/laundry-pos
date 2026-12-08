// Prints straight to a Bluetooth thermal printer from the browser (Web Bluetooth), so the shop
// needs no paid or branded printer app. It works in Chrome and Edge on Android, Windows, Mac and
// Chromebooks, with printers that use Bluetooth Low Energy (most cheap 58 mm printers do).
// iPhone and iPad browsers cannot reach Bluetooth printers; those keep the print dialog.

const METHOD_KEY = 'laundry-pos:stub-print-method'
const PRINTER_KEY = 'laundry-pos:bluetooth-printer'

// The print services that common thermal printers expose. A printer's service must be named
// here before the browser lets the app write to it.
const PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ae3a-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ff80-0000-1000-8000-00805f9b34fb',
]

// The smallest Bluetooth packet; every printer accepts it.
const CHUNK = 20

let device = null
let characteristic = null
let queue = Promise.resolve()

export function bluetoothSupported() {
  return typeof navigator !== 'undefined' && Boolean(navigator.bluetooth) && window.isSecureContext
}

// How this device prints claim stubs: 'browser' (the print dialog) or 'bluetooth' (direct).
export function stubPrintMethod() {
  try {
    return localStorage.getItem(METHOD_KEY) === 'bluetooth' ? 'bluetooth' : 'browser'
  } catch {
    return 'browser'
  }
}

export function setStubPrintMethod(method) {
  try {
    if (method === 'bluetooth') localStorage.setItem(METHOD_KEY, 'bluetooth')
    else localStorage.removeItem(METHOD_KEY)
  } catch {
    // Private mode: the choice lasts until the page reloads.
  }
}

// The printer this device last connected to: { id, name }, or null.
export function savedPrinter() {
  try {
    return JSON.parse(localStorage.getItem(PRINTER_KEY)) ?? null
  } catch {
    return null
  }
}

function savePrinter(chosen) {
  try {
    localStorage.setItem(PRINTER_KEY, JSON.stringify({ id: chosen.id, name: chosen.name || 'Bluetooth printer' }))
  } catch {
    // Private mode: the printer is remembered until the page reloads.
  }
}

function dropConnection() {
  characteristic = null
}

function adopt(chosen) {
  if (device === chosen) return
  device?.removeEventListener('gattserverdisconnected', dropConnection)
  device = chosen
  characteristic = null
  device.addEventListener('gattserverdisconnected', dropConnection)
}

// Opens the browser's Bluetooth list so staff can pick the printer. Must run from a tap.
export async function choosePrinter() {
  if (!bluetoothSupported()) throw new Error(unsupportedMessage())
  let chosen
  try {
    chosen = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: PRINTER_SERVICES })
  } catch (error) {
    if (error?.name === 'NotFoundError') return null // closed the list without choosing
    throw new Error(bluetoothMessage(error))
  }
  adopt(chosen)
  await connect()
  savePrinter(chosen)
  return savedPrinter()
}

// Finds the remembered printer again after the page reloads, where the browser allows it.
async function restore() {
  if (device) return true
  const saved = savedPrinter()
  if (!saved || !navigator.bluetooth?.getDevices) return false
  try {
    const known = await navigator.bluetooth.getDevices()
    const match = known.find(candidate => candidate.id === saved.id)
    if (!match) return false
    adopt(match)
    return true
  } catch {
    return false
  }
}

async function connect() {
  if (characteristic && device.gatt.connected) return characteristic
  let server
  try {
    server = device.gatt.connected ? device.gatt : await device.gatt.connect()
  } catch (error) {
    throw new Error(`Could not connect to ${device.name || 'the printer'}. Check it is on, nearby and not connected to another phone. (${bluetoothMessage(error)})`)
  }
  let services = []
  try {
    services = await server.getPrimaryServices()
  } catch {
    // No allowed services found; reported below.
  }
  for (const service of services) {
    let found = []
    try {
      found = await service.getCharacteristics()
    } catch {
      continue
    }
    const writable = found.find(candidate => candidate.properties.writeWithoutResponse || candidate.properties.write)
    if (writable) {
      characteristic = writable
      return characteristic
    }
  }
  server.disconnect?.()
  throw new Error(`${device.name || 'This printer'} connected, but it does not accept print data over Bluetooth Low Energy. Use the print dialog instead.`)
}

async function send(bytes) {
  const target = await connect()
  const withResponse = target.properties.write
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const chunk = bytes.slice(start, start + CHUNK)
    if (withResponse) {
      await (target.writeValueWithResponse ? target.writeValueWithResponse(chunk) : target.writeValue(chunk))
    } else {
      await (target.writeValueWithoutResponse ? target.writeValueWithoutResponse(chunk) : target.writeValue(chunk))
      // Give the printer's small buffer time to empty.
      await new Promise(resolve => setTimeout(resolve, 15))
    }
  }
}

// Sends ESC/POS bytes to the printer. Returns an error message, or '' once printed.
export async function printBytes(bytes) {
  if (!bluetoothSupported()) return unsupportedMessage()
  if (!(await restore())) {
    // From a tap (Print claim stub) the browser may still let staff pick the printer now.
    if (!navigator.userActivation?.isActive) {
      return 'Connect the Bluetooth printer again in Settings → Claim stub printer, then print the stub from the order.'
    }
    try {
      if (!(await choosePrinter())) return 'No printer was chosen. Print the claim stub again and pick the printer.'
    } catch (error) {
      return error.message
    }
  }
  const job = queue.then(() => send(bytes))
  queue = job.catch(() => {})
  try {
    await job
    return ''
  } catch (error) {
    dropConnection()
    return error.message || 'The claim stub did not reach the printer. Check it is on and nearby, then try again.'
  }
}

// Forgets the printer on this device.
export async function forgetPrinter() {
  const old = device
  device = null
  characteristic = null
  try {
    localStorage.removeItem(PRINTER_KEY)
  } catch {
    // Nothing remembered.
  }
  if (old) {
    old.removeEventListener('gattserverdisconnected', dropConnection)
    if (old.gatt.connected) old.gatt.disconnect()
    try {
      await old.forget?.()
    } catch {
      // Older browsers keep the permission; harmless.
    }
  }
}

function unsupportedMessage() {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Bluetooth printing needs the app opened over https.'
  }
  return 'This browser cannot print to Bluetooth printers. Use Chrome or Edge on Android, Windows, Mac or a Chromebook, or switch this device to the print dialog.'
}

function bluetoothMessage(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return 'Bluetooth permission was refused. Allow Bluetooth (and Nearby devices on Android) for this browser, then try again.'
  }
  if (error?.message?.includes('globally disabled') || error?.name === 'NotSupportedError') {
    return 'Bluetooth is off or not available. Turn on Bluetooth and try again.'
  }
  return error?.message || 'Bluetooth error'
}
