// Shows one photo of a job.
import { proxyPhoto } from '../../../../../../../lib/photo-proxy'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; photoId: string }> }) {
  const { id, photoId } = await params
  return proxyPhoto(`/api/v1/jobs/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`)
}
