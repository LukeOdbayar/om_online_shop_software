// The real cost of a China order in tögrög. Same formula as the Go API
// (internal/china/orders.go), so the page can add up while you type.
export type CostInput = {
  items: { qty: number; price_yuan: number }[]
  yuan_rate: number
  china_shipping_yuan: number
  bank_fee: number
  card_fee_pct: number
  cargo_kg: number
  cargo_price_per_kg: number
  customs: number
}

export function orderCosts(o: CostInput) {
  const goodsYuan = o.items.reduce((sum, it) => sum + it.qty * it.price_yuan, 0)
  const goods = goodsYuan * o.yuan_rate
  const shipping = o.china_shipping_yuan * o.yuan_rate
  const cardFee = ((goods + shipping) * o.card_fee_pct) / 100
  const cargo = o.cargo_kg * o.cargo_price_per_kg
  const total = goods + shipping + o.bank_fee + cardFee + cargo + o.customs
  // Fees are shared between items by price: a dearer item carries more of them.
  const unit = o.items.map((it) => (goodsYuan > 0 && it.qty > 0 ? (total * ((it.qty * it.price_yuan) / goodsYuan)) / it.qty : 0))
  return {
    goodsYuan,
    goods: Math.round(goods),
    shipping: Math.round(shipping),
    bankFee: o.bank_fee,
    cardFee: Math.round(cardFee),
    cargo: Math.round(cargo),
    customs: o.customs,
    total: Math.round(total),
    unit: unit.map(Math.round),
  }
}
