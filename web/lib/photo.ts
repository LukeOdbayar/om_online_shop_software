// Makes a photo smaller in the browser before it is sent, so big phone photos fit in 5 MB.
import { MAX_PHOTO, PHOTO_TYPES } from './money'

const SMALL_ENOUGH = 1024 * 1024
const LONGEST_SIDE = 2000 // still sharp enough to read a receipt

export async function shrinkPhoto(file: File): Promise<File> {
  if (file.type === 'application/pdf') return file
  if (file.size <= SMALL_ENOUGH && PHOTO_TYPES.includes(file.type)) return file
  try {
    const picture = await createImageBitmap(file)
    const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(picture.width * scale)
    canvas.height = Math.round(picture.height * scale)
    const paper = canvas.getContext('2d')
    if (!paper) return file
    paper.fillStyle = '#fff'
    paper.fillRect(0, 0, canvas.width, canvas.height)
    paper.drawImage(picture, 0, 0, canvas.width, canvas.height)
    picture.close()
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85))
    if (!blob || (blob.size >= file.size && PHOTO_TYPES.includes(file.type))) return file
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file // not a picture this browser can open: photoError says what is wrong
  }
}

// What is wrong with a file, or null when it can be sent.
export function photoError(file: File, types: string[]) {
  if (!types.includes(file.type)) return 'photo_type'
  if (file.size > MAX_PHOTO) return 'photo_too_big'
  return null
}
