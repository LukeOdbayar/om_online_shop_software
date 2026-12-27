// Shows one photo of an item that was brought in.
import { proxyPhoto } from '../../../../../../lib/photo-proxy'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  return proxyPhoto(`/api/v1/returns/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`)
}
