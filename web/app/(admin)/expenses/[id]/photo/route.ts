// Shows the receipt photo of an expense.
import { proxyPhoto } from '../../../../../lib/photo-proxy'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return proxyPhoto(`/api/v1/expenses/${encodeURIComponent(id)}/photo`)
}
