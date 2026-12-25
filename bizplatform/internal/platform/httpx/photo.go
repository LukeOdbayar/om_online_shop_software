package httpx

import (
	"io"
	"net/http"
	"slices"
)

const maxPhoto = 5 << 20 // 5 MB

var (
	ErrPhotoTooBig = NewError(http.StatusRequestEntityTooLarge, "photo_too_big", "The photo must be 5 MB or smaller")
	ErrPhotoType   = NewError(http.StatusUnsupportedMediaType, "photo_type", "This kind of file is not allowed")
)

// ReadPhoto reads the file from a multipart form (field "photo", at most 5 MB).
// The type is read from the file itself, not from its name, and must be one of types.
func ReadPhoto(r *http.Request, types []string) (photo []byte, kind string, err error) {
	form, err := r.MultipartReader()
	if err != nil {
		return nil, "", BadRequest("Send the photo as a form")
	}
	for {
		part, err := form.NextPart()
		if err != nil {
			return nil, "", BadRequest("No photo was sent")
		}
		if part.FormName() != "photo" {
			continue
		}
		if photo, err = io.ReadAll(io.LimitReader(part, maxPhoto+1)); err != nil {
			return nil, "", BadRequest("The photo did not arrive whole")
		}
		break
	}
	if len(photo) > maxPhoto {
		_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 4*maxPhoto)) // read the rest, so the answer arrives
		return nil, "", ErrPhotoTooBig
	}
	kind = http.DetectContentType(photo)
	if !slices.Contains(types, kind) {
		return nil, "", ErrPhotoType
	}
	return photo, kind, nil
}
