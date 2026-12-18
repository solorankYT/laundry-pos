import { ShoppingBag, Wallet } from 'lucide-react'

// The two kinds of money taken from the drawer.
export const KINDS = {
  expense: { label: 'Bought something', Icon: ShoppingBag },
  salary: { label: 'Salary', Icon: Wallet },
}

// What an entry is, in a few words: "Detergent" or "Salary · Joy".
export function moneyOutLabel(item) {
  return item.kind === 'salary' ? `Salary · ${item.paid_to_name ?? 'Someone'}` : item.reason
}
