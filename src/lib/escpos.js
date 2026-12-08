// A small ESC/POS writer: the command language almost every thermal receipt printer speaks.
// It builds the bytes the app sends straight to a Bluetooth printer, so no printer app is needed.
// Text is kept to plain ASCII, which every printer's default character table can print.

const ESC = 0x1b
const GS = 0x1d
const LF = 0x0a

// Characters printers' default table cannot print, spelled out instead.
const REPLACE = {
  '₱': 'P', '×': 'x', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '•': '*', '\u00a0': ' ',
}

export function toAscii(text) {
  return String(text ?? '')
    .replace(/[₱×–—‘’“”…•\u00a0]/g, char => REPLACE[char])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e\n]/g, '?')
}

// Splits text into lines of at most `width` characters, breaking between words where it can.
export function wrap(text, width) {
  const lines = []
  for (const paragraph of toAscii(text).split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let rest = word
      while (rest.length > width) {
        if (line) { lines.push(line); line = '' }
        lines.push(rest.slice(0, width))
        rest = rest.slice(width)
      }
      if (!rest) continue
      if (!line) line = rest
      else if (line.length + 1 + rest.length <= width) line += ` ${rest}`
      else { lines.push(line); line = rest }
    }
    lines.push(line)
  }
  return lines
}

export class EscPos {
  // 32 characters a line fits 58 mm paper in the printer's normal font.
  constructor(width = 32) {
    this.width = width
    this.bytes = [ESC, 0x40] // reset the printer
  }

  raw(...values) {
    this.bytes.push(...values)
    return this
  }

  text(value) {
    for (const char of toAscii(value)) this.bytes.push(char.charCodeAt(0))
    return this
  }

  line(value = '') {
    return this.text(value).raw(LF)
  }

  align(where) {
    return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[where] ?? 0)
  }

  bold(on) {
    return this.raw(ESC, 0x45, on ? 1 : 0)
  }

  // Character size: 1 is normal, 2 is double width and height.
  size(times) {
    const n = Math.min(Math.max(times, 1), 8) - 1
    return this.raw(GS, 0x21, (n << 4) | n)
  }

  // Word-wrapped text; at size 2 a line holds half as many characters.
  paragraph(value, times = 1) {
    for (const line of wrap(value, Math.floor(this.width / times))) this.line(line)
    return this
  }

  rule(char = '-') {
    return this.line(char.repeat(this.width))
  }

  // A label on the left and a value on the right; a long label wraps above the value.
  row(label, value) {
    const right = toAscii(value)
    // A value too long to share the line (a long name) goes under the label, wrapped.
    if (right.length > this.width - 9) {
      for (const line of wrap(label, this.width)) this.line(line)
      for (const line of wrap(right, this.width - 2)) this.line(`  ${line}`)
      return this
    }
    const room = Math.max(this.width - right.length - 1, 8)
    const lines = wrap(label, room)
    const last = lines.pop()
    for (const line of lines) this.line(line)
    if (last.length + 1 + right.length > this.width) return this.line(last).line(right.padStart(this.width))
    return this.line(last + right.padStart(this.width - last.length))
  }

  feed(lines = 1) {
    return this.raw(ESC, 0x64, lines)
  }

  toBytes() {
    return new Uint8Array(this.bytes)
  }
}
